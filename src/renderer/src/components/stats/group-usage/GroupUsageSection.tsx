export function GroupUsageSection({
  title,
  about,
  children
}: {
  title: string
  about?: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <section className="rounded-lg border border-border/60 bg-card/40 p-4">
      <h4 className="text-sm font-semibold text-foreground">{title}</h4>
      {about ? <p className="mt-1 text-xs text-muted-foreground">{about}</p> : null}
      <div className="mt-2">{children}</div>
    </section>
  )
}
