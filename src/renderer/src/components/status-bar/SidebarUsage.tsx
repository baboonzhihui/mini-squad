import { StatusBarUsageArea } from './StatusBarUsageArea'
import { useStatusBarController } from './composition/use-status-bar-controller'

export default function SidebarUsage(): React.JSX.Element {
  const controller = useStatusBarController(false, 'sidebar')
  return (
    <div className="flex min-w-0 flex-1 items-center whitespace-nowrap text-xs">
      {controller && <StatusBarUsageArea controller={controller} />}
    </div>
  )
}
