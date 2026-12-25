//! Runs a command in a CLI process that Squad keeps loaded (warm-cli-pool.ts).
//! The protocol is src/shared/cli/warm-cli-protocol.ts.

use std::env;
use std::fs::{self, File, OpenOptions};
use std::io::{self, IsTerminal, Read, Write};
use std::os::windows::fs::OpenOptionsExt;
use std::path::{Path, PathBuf};
use std::thread::sleep;
use std::time::{Duration, Instant};

/// Commands agents repeat. Others launch apps, own the console or are rare.
const FORWARDED_COMMANDS: [&str; 7] = [
    "bot",
    "orchestration",
    "squad",
    "repo",
    "worktree",
    "project",
    "automations",
];
const DISABLE_VARIABLE: &str = "ORCA_WARM_CLI";
/// Under the time the launcher's own CLI takes to load.
const LOADING_WAIT: Duration = Duration::from_millis(900);
const LOADING_POLL: Duration = Duration::from_millis(5);
/// An older one belongs to a worker that never finished loading.
const LOADING_MAX_AGE: Duration = Duration::from_secs(10);
/// How long the app may take to list a replacement after every worker was claimed. The directory
/// exists only while it keeps workers.
const REPLACEMENT_WAIT: Duration = Duration::from_millis(100);

/// The command's exit code, or None when nothing ran and the caller should run it.
pub fn run(cli_directory: &Path) -> Option<i32> {
    let args = utf8(env::args_os().skip(1))?;
    if !FORWARDED_COMMANDS.contains(&args.first()?.as_str())
        || env::var(DISABLE_VARIABLE).as_deref() == Ok("0")
    {
        return None;
    }
    let (mut pipe, token) = claim(&warm_directory()?, cli_directory)?;
    write_frame(&mut pipe, b'H', &hello(&token, &args)?).ok()?;
    match read_frame(&mut pipe) {
        Ok((b'A', _)) => Some(relay(&mut pipe)),
        // Nothing has run before the worker accepts.
        _ => None,
    }
}

fn warm_directory() -> Option<PathBuf> {
    let profile = match env::var_os("ORCA_USER_DATA_PATH") {
        Some(path) if !path.is_empty() => PathBuf::from(path),
        _ => PathBuf::from(env::var_os("APPDATA")?).join("mini-squad"),
    };
    Some(profile.join("cli-warm"))
}

fn claim(directory: &Path, cli_directory: &Path) -> Option<(File, String)> {
    let started = Instant::now();
    let mut last_loading = started;
    loop {
        let mut loading = false;
        for entry in fs::read_dir(directory).ok()?.flatten() {
            let path = entry.path();
            match path.extension().and_then(|extension| extension.to_str()) {
                Some("ready") => {
                    if let Some(claimed) = claim_worker(&path, cli_directory) {
                        return Some(claimed);
                    }
                    // Another launcher has it, or a scanner does for a moment.
                    loading = true;
                }
                Some("warming") => {
                    loading |= entry
                        .metadata()
                        .and_then(|metadata| metadata.modified())
                        .ok()
                        .and_then(|modified| modified.elapsed().ok())
                        .is_some_and(|age| age < LOADING_MAX_AGE);
                }
                _ => {}
            }
        }
        if loading {
            last_loading = Instant::now();
        }
        if last_loading.elapsed() >= REPLACEMENT_WAIT || started.elapsed() >= LOADING_WAIT {
            return None;
        }
        sleep(LOADING_POLL);
    }
}

fn claim_worker(ready: &Path, cli_directory: &Path) -> Option<(File, String)> {
    let contents = take_file(ready).ok()?;
    let mut lines = contents.lines();
    let (pipe, token, worker_directory) = (lines.next()?, lines.next()?, lines.next()?);
    // Another copy of the app may share the profile; its CLI can be another version.
    if !worker_directory.eq_ignore_ascii_case(cli_directory.to_str()?) {
        return None;
    }
    let pipe = OpenOptions::new().read(true).write(true).open(pipe).ok()?;
    Some((pipe, token.to_owned()))
}

/// Reads and deletes a file that only one launcher can get. Renaming it does not decide that: two
/// that opened it first both succeed, since Windows renames through the handle.
fn take_file(path: &Path) -> io::Result<String> {
    const GENERIC_READ: u32 = 0x8000_0000;
    const DELETE: u32 = 0x0001_0000;
    const FILE_FLAG_DELETE_ON_CLOSE: u32 = 0x0400_0000;
    let mut file = OpenOptions::new()
        .access_mode(GENERIC_READ | DELETE)
        .share_mode(0)
        .custom_flags(FILE_FLAG_DELETE_ON_CLOSE)
        .open(path)?;
    let mut contents = String::new();
    file.read_to_string(&mut contents)?;
    Ok(contents)
}

fn hello(token: &str, args: &[String]) -> Option<Vec<u8>> {
    let flag = |terminal: bool| if terminal { '1' } else { '0' };
    let mut fields = vec![
        token.to_owned(),
        env::current_dir().ok()?.to_str()?.to_owned(),
        [
            flag(io::stdin().is_terminal()),
            flag(io::stdout().is_terminal()),
            flag(io::stderr().is_terminal()),
        ]
        .iter()
        .collect(),
        args.len().to_string(),
    ];
    fields.extend_from_slice(args);
    for (name, value) in env::vars_os() {
        let name = name.into_string().ok()?;
        // cmd.exe's hidden per-drive directories, such as `=C:`.
        if !name.starts_with('=') {
            fields.push(format!("{name}={}", value.into_string().ok()?));
        }
    }
    Some(fields.join("\0").into_bytes())
}

fn relay(pipe: &mut File) -> i32 {
    let mut stdin = io::stdin().lock();
    let mut chunk = vec![0; 64 * 1024];
    loop {
        let Ok((kind, payload)) = read_frame(pipe) else {
            eprintln!("The Squad CLI process ended before the command finished.");
            return 1;
        };
        match kind {
            // A closed output must not stop the command, as with the CLI's own streams.
            b'O' => drop(write_output(io::stdout().lock(), &payload)),
            b'E' => drop(write_output(io::stderr().lock(), &payload)),
            b'S' => {
                let length = stdin.read(&mut chunk).unwrap_or(0);
                if write_frame(pipe, b'I', &chunk[..length]).is_err() {
                    return 1;
                }
            }
            b'Q' => {
                return payload
                    .try_into()
                    .map(i32::from_le_bytes)
                    .unwrap_or(1)
            }
            _ => {}
        }
    }
}

fn write_output(mut output: impl Write, payload: &[u8]) -> io::Result<()> {
    output.write_all(payload)?;
    output.flush()
}

fn write_frame(pipe: &mut File, kind: u8, payload: &[u8]) -> io::Result<()> {
    let length = u32::try_from(payload.len()).map_err(io::Error::other)?;
    let mut frame = Vec::with_capacity(payload.len() + 5);
    frame.push(kind);
    frame.extend_from_slice(&length.to_le_bytes());
    frame.extend_from_slice(payload);
    pipe.write_all(&frame)
}

fn read_frame(pipe: &mut File) -> io::Result<(u8, Vec<u8>)> {
    let mut header = [0; 5];
    pipe.read_exact(&mut header)?;
    let length = u32::from_le_bytes([header[1], header[2], header[3], header[4]]);
    let mut payload = vec![0; length as usize];
    pipe.read_exact(&mut payload)?;
    Ok((header[0], payload))
}

fn utf8(values: impl Iterator<Item = std::ffi::OsString>) -> Option<Vec<String>> {
    values.map(|value| value.into_string().ok()).collect()
}
