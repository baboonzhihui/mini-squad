import { botFailureMessage, botFailureOutdatedPeer } from './bot-failure-message'
import { HostUpdateNotice } from '../host-update-notice/HostUpdateNotice'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useEffect, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { Check, Users } from 'lucide-react-native'
import { BottomDrawer } from '../components/bottom-drawer/BottomDrawer'
import { BottomDrawerModalHost } from '../components/bottom-drawer/bottom-drawer-modal-host'
import { SheetHeader } from '../components/nav-bar/SheetHeader'
import {
  LIST_FACE_INSET,
  LIST_FACE_SLOT,
  ListGroup,
  ListRow,
  SectionHeader
} from '../components/list/ListGroup'
import { PickerModal } from '../components/sheets/PickerModal'
import { SettingsNote } from '../settings/settings-screen-frame'
import { TextField } from '../components/composer-input/TextField'
import { MobileBotAvatar } from './MobileBotAvatar'
import { MobileBotFaceStack } from './MobileBotFaceStack'
import { MobileBotGroupRoleNotes } from './MobileBotGroupRoleNotes'
import { mobileBotAvatarSource } from './host-bot-row-facts'
import type { PhoneBot } from './host-bots-operations'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import type { BotGroup } from '../../../src/shared/bots/bot-group'
import { botGroupBoundProjectId } from '../../../src/shared/bots/bot-group-project'
import { groupCreate, groupProjectsRead, groupUpdate } from './bot-group-operations'
import { useBotPurposes } from './use-bot-purposes'
import { groupStylesSheet } from './mobile-bot-group-styles'
import {
  BOT_GROUP_NAME_MAX_LENGTH,
  botGroupMissing,
  botGroupNameSuggestion,
  botGroupPickOrder,
  botGroupUnchanged
} from '../../../src/shared/bots/bot-group-pick'
import { sliceAtCodeUnitLimit } from '../../../src/shared/text/surrogate-safe-text-slice'
import { pressedStyle } from '../theme/mobile-theme'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import { useThemedStyles } from '../theme/themed-styles'

type GroupProjectOption = { id: string; displayName: string }

/** New group and Edit group in one sheet: a live picture, the name, then the bots to pick. */
export function MobileBotGroupMembers({
  group,
  initialProjectId,
  bots,
  client,
  hostName,
  onClose,
  onSaved
}: {
  group?: BotGroup
  initialProjectId?: string
  bots: readonly PhoneBot[]
  client: RpcClient
  /** The computer the group runs on, which its own bots are on. */
  hostName: string
  onClose: () => void
  onSaved: (group: BotGroup) => void
}) {
  const styles = useThemedStyles(groupStylesSheet)
  const colors = useMobileColors()
  const t = useMobileTranslation()
  // In pick order: the picture and the suggested name follow it.
  const [selected, setSelected] = useState<string[]>(
    () => group?.members.map((member) => member.botId) ?? []
  )
  const savedProjectId = group?.projectId ?? ''
  const [projectId, setProjectId] = useState<string>(() =>
    group ? (botGroupBoundProjectId(group, bots) ?? '') : (initialProjectId ?? '')
  )
  const [projects, setProjects] = useState<GroupProjectOption[]>([])
  const [projectPickerOpen, setProjectPickerOpen] = useState(false)
  const [name, setName] = useState(group?.name ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [outdatedPeer, setOutdatedPeer] = useState<string | null>(null)
  const purposes = useBotPurposes(client)
  useEffect(() => {
    let live = true
    void groupProjectsRead
      .request(client)
      .then((reply) => {
        if (!live) {
          return
        }
        const parsed = groupProjectsRead.interpret(reply)
        if (!parsed.accepted) {
          return
        }
        setProjects(
          [...parsed.value.projects].sort((a, b) => a.displayName.localeCompare(b.displayName))
        )
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [client])
  const savedIds = group?.members.map((member) => member.botId) ?? []
  const picked = botGroupPickOrder(savedIds, selected).flatMap(
    (id) => bots.find((bot) => bot.id === id) ?? []
  )
  // Bots on paired computers: the phone keeps them as they are, since a save without them keeps them.
  // They carry no `id`, so an uploaded picture, which is on that computer, shows as letters.
  const remote = group?.remoteMembers ?? []
  const fromMembers = suggestName(
    [...picked, ...remote].map((bot) => bot.name),
    t
  )
  const suggestion = name || !group ? null : fromMembers
  const missingKey = botGroupMissing(picked.length + remote.length, name, group !== undefined)
  const missing =
    remote.length > 0 && picked.length === 0
      ? t('bots.groups.needsLocalBot', 'This group needs at least one bot on this computer.')
      : missingKey === 'pickTwo'
        ? t('bots.groups.pickTwo', 'Pick 2 or more bots')
        : missingKey === 'pickOne'
          ? t('bots.groups.pickOne', 'Pick a bot')
          : missingKey === 'nameIt'
            ? t('bots.groups.nameIt', 'Name the group')
            : null
  const unchanged =
    group !== undefined &&
    botGroupUnchanged(
      { name: group.name, botIds: savedIds },
      name,
      picked.map((bot) => bot.id)
    ) &&
    projectId === savedProjectId
  const defaultId = group?.replyMode.kind === 'bot' ? group.replyMode.botId : null
  const allSelected = bots.length > 0 && bots.every((bot) => selected.includes(bot.id))
  const selectedProjectLabel = projectId
    ? (projects.find((project) => project.id === projectId)?.displayName ?? projectId)
    : t('bots.groups.projectNone', 'No project (standalone folder)')
  const toggle = (id: string) => {
    setSelected((current) =>
      current.includes(id) ? current.filter((x) => x !== id) : [...current, id]
    )
  }
  const toggleAll = () => {
    setSelected(allSelected ? [] : bots.map((bot) => bot.id))
  }
  const save = async () => {
    if (busy || missing || unchanged) {
      return
    }
    setBusy(true)
    const botIds = picked.map((bot) => bot.id)
    try {
      const result = group
        ? groupUpdate.interpret(
            await groupUpdate.request(client, {
              groupId: group.id,
              revision: group.revision,
              name: name.trim(),
              botIds,
              projectId: projectId || null
            })
          )
        : groupCreate.interpret(
            await groupCreate.request(client, {
              ...(name.trim()
                ? { name: name.trim() }
                : { name: fromMembers ?? '', autoName: true }),
              botIds,
              ...(projectId ? { projectId } : {})
            })
          )
      onSaved(result.group)
    } catch (error) {
      setError(botFailureMessage(error) ?? String(error))
      setOutdatedPeer(botFailureOutdatedPeer(error))
      setBusy(false)
    }
  }
  return (
    <BottomDrawerModalHost>
      <BottomDrawer
        visible
        interactive={!projectPickerOpen}
        onClose={() => {
          if (!busy) {
            onClose()
          }
        }}
      >
        <SheetHeader
          title={
            group
              ? t('bots.groups.manageMembers', 'Manage members')
              : t('bots.groups.newGroup', 'New group')
          }
          leading={{
            label: t('bots.groups.cancel', 'Cancel'),
            onPress: onClose,
            disabled: busy
          }}
          trailing={{
            label: group ? t('bots.groups.save', 'Save') : t('bots.groups.create', 'Create'),
            onPress: () => void save(),
            disabled: missing !== null || unchanged,
            busy
          }}
        />
        <View style={styles.picture}>
          {/* Mounted while empty too, so the first face picked pops in like the rest. */}
          <MobileBotFaceStack
            slot={96}
            ringColor={colors.sheetSurface}
            pop
            faces={[
              ...picked.map((bot) => ({ id: bot.id, avatar: mobileBotAvatarSource(bot) })),
              ...remote.map((bot) => ({
                id: `${bot.environmentId}:${bot.botId}`,
                avatar: mobileBotAvatarSource(bot)
              }))
            ]}
          />
          {picked.length + remote.length === 0 ? (
            // The desktop dialog's empty picture, so the space reads as the group's picture to come.
            <View style={[styles.emptyPicture, styles.emptyPictureOver]}>
              <Users size={28} strokeWidth={1.5} color={colors.textMuted} />
            </View>
          ) : null}
        </View>
        <View style={styles.nameField}>
          <TextField
            value={name}
            onChangeText={setName}
            placeholder={t('bots.groups.namePlaceholder', 'Name your group')}
            maxLength={BOT_GROUP_NAME_MAX_LENGTH}
          />
          {suggestion ? (
            <Pressable accessibilityRole="button" onPress={() => setName(suggestion)}>
              <Text style={[styles.label, styles.centered, styles.suggestion]}>
                {t('bots.groups.useSuggestion', 'Use “{{name}}”', { name: suggestion })}
              </Text>
            </Pressable>
          ) : group || name ? null : (
            <Text style={[styles.label, styles.centered, styles.suggestion]}>
              {t(
                'bots.groups.autoNameHint',
                'Leave it empty and AI names it from your first message'
              )}
            </Text>
          )}
        </View>
        <SectionHeader title={t('bots.groups.projectLabel', 'Project')} first />
        <ListGroup>
          <ListRow
            title={t('bots.groups.projectLabel', 'Project')}
            value={selectedProjectLabel}
            picker
            disabled={busy}
            onPress={() => setProjectPickerOpen(true)}
          />
        </ListGroup>
        <SectionHeader
          title={t('bots.groups.members', 'Members')}
          count={picked.length > 0 ? picked.length : undefined}
          action={
            !group && bots.length > 1 ? (
              <Pressable
                accessibilityRole="button"
                disabled={busy}
                hitSlop={8}
                onPress={toggleAll}
                style={({ pressed }) => [
                  styles.selectAllButton,
                  pressed && pressedStyle,
                  busy && styles.disabled
                ]}
              >
                <Text style={styles.selectAllText}>
                  {allSelected
                    ? t('bots.groups.clearRoles', 'Deselect all')
                    : t('bots.groups.pickAllRoles', 'Select all')}
                </Text>
              </Pressable>
            ) : undefined
          }
        />
        <ListGroup separatorInset={LIST_FACE_INSET}>
          {bots.map((bot) => {
            const checked = selected.includes(bot.id)
            return (
              <ListRow
                key={bot.id}
                title={bot.name}
                emphasis="content"
                subtitle={purposes.get(bot.id)}
                subtitleLines={1}
                leading={
                  <MobileBotAvatar avatar={mobileBotAvatarSource(bot)} size={LIST_FACE_SLOT} />
                }
                accessory={
                  checked ? (
                    <Check size={17} color={colors.textPrimary} strokeWidth={2.4} />
                  ) : (
                    <View style={styles.checkSpace} />
                  )
                }
                checked={checked}
                accessibilityRole="checkbox"
                disabled={busy}
                onPress={() => toggle(bot.id)}
              />
            )
          })}
        </ListGroup>
        {remote.length > 0 ? (
          // Kept as they are, so in a group of their own with no checks: none can be picked or dropped here.
          <View style={styles.remote}>
            <ListGroup separatorInset={LIST_FACE_INSET}>
              {remote.map((bot) => (
                <ListRow
                  key={`${bot.environmentId}:${bot.botId}`}
                  title={bot.name}
                  emphasis="content"
                  leading={
                    <MobileBotAvatar avatar={mobileBotAvatarSource(bot)} size={LIST_FACE_SLOT} />
                  }
                  subtitle={bot.computer}
                  subtitleLines={1}
                />
              ))}
            </ListGroup>
            <SettingsNote>
              {t(
                'bots.groups.remoteOnComputer',
                'Add or remove bots from other computers in Orca on {{host}}.',
                { host: hostName }
              )}
            </SettingsNote>
          </View>
        ) : null}
        {missing ? <SettingsNote>{missing}</SettingsNote> : null}
        <MobileBotGroupRoleNotes
          picked={picked}
          leaving={
            defaultId && !selected.includes(defaultId)
              ? bots.find((bot) => bot.id === defaultId)?.name
              : undefined
          }
          forProject={projectId !== ''}
        />
        {outdatedPeer ? (
          <ListGroup>
            <HostUpdateNotice
              variant="row"
              serverName={outdatedPeer}
              feature={t(
                'bots.groups.peerNeedsNewerOrca',
                'Adding its bots to a group needs a newer version.'
              )}
            />
          </ListGroup>
        ) : error ? (
          <SettingsNote error>{error}</SettingsNote>
        ) : null}
      </BottomDrawer>
      <PickerModal
        visible={projectPickerOpen}
        zIndex={1100}
        title={t('bots.groups.projectLabel', 'Project')}
        selected={projectId}
        searchable={projects.length > 6}
        options={[
          { value: '', label: t('bots.groups.projectNone', 'No project (standalone folder)') },
          ...projects.map((project) => ({ value: project.id, label: project.displayName }))
        ]}
        onSelect={setProjectId}
        onClose={() => setProjectPickerOpen(false)}
      />
    </BottomDrawerModalHost>
  )
}

/** The shared suggestion, in the phone's words. */
function suggestName(
  names: readonly string[],
  t: ReturnType<typeof useMobileTranslation>
): string | null {
  const suggestion = botGroupNameSuggestion(names)
  if (!suggestion) {
    return null
  }
  const text =
    suggestion.key === 'suggestTwo'
      ? t('bots.groups.suggestTwo', '{{a}} & {{b}}', suggestion.values)
      : suggestion.key === 'suggestThree'
        ? t('bots.groups.suggestThree', '{{a}}, {{b}} & {{c}}', suggestion.values)
        : t('bots.groups.suggestMore', '{{a}}, {{b}} & {{count}} more', suggestion.values)
  return sliceAtCodeUnitLimit(text, BOT_GROUP_NAME_MAX_LENGTH)
}
