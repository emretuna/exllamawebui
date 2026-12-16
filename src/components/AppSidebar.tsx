import { NavLink, useLocation } from 'react-router-dom'
import {
  Activity, Binary, Box, ChevronRight, FileCode2, Gauge, Layers, LayoutDashboard, ListChecks,
  MessageSquare, NotebookText, ScanSearch, Settings2, Terminal,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import {
  Sidebar, SidebarContent, SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarHeader,
  SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarMenuSub, SidebarMenuSubButton,
} from '@/components/ui/sidebar'

interface NavItem { to: string; label: string; icon: LucideIcon }

const WORK: NavItem[] = [
  { to: '/', label: 'Chat', icon: MessageSquare },
  { to: '/notebook', label: 'Notebook', icon: NotebookText },
]

const ADMIN_SUB: NavItem[] = [
  { to: '/admin', label: 'Admin overview', icon: LayoutDashboard },
  { to: '/admin/loras', label: 'LoRA adapters', icon: Layers },
  { to: '/admin/templates', label: 'Chat templates', icon: FileCode2 },
  { to: '/admin/tokens', label: 'API tokens', icon: Binary },
  { to: '/admin/embeddings', label: 'Embedding models', icon: Box },
  { to: '/admin/decisions', label: 'Decisions', icon: ListChecks },
  { to: '/admin/systemone', label: 'SystemOne', icon: ScanSearch },
  { to: '/admin/metrics', label: 'Metrics', icon: Gauge },
  { to: '/admin/kobold', label: 'Kobold API', icon: Terminal },
]

export default function AppSidebar() {
  const { pathname } = useLocation()
  const adminActive = pathname === '/admin' || pathname.startsWith('/admin/') || pathname.startsWith('/admin')

  return (
    <Sidebar>
      <SidebarHeader>
        <div className="px-2 py-2 text-2xl font-bold tracking-tight">Exllama WebUi</div>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Everyday</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {WORK.map((item) => (
                <SidebarMenuItem key={item.to}>
                  <SidebarMenuButton asChild size="lg" className="text-base [&_svg]:size-5" isActive={pathname === item.to} tooltip={item.label}>
                    <NavLink to={item.to}>
                      <item.icon />
                      <span>{item.label}</span>
                    </NavLink>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        <SidebarGroup>
          <SidebarGroupLabel>Server</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton asChild size="lg" className="text-base [&_svg]:size-5" isActive={pathname === '/status'} tooltip="Server & models">
                  <NavLink to="/status">
                    <Activity />
                    <span>Server & models</span>
                  </NavLink>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <Collapsible className="group/collapsible">
                <SidebarMenuItem>
                  <CollapsibleTrigger asChild>
                    <SidebarMenuButton size="lg" className="text-base [&_svg]:size-5" isActive={adminActive}>
                      <Settings2 />
                      <span>Admin</span>
                      <ChevronRight className="ml-auto transition-transform group-data-[state=open]/collapsible:rotate-90" />
                    </SidebarMenuButton>
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <SidebarMenuSub>
                      {ADMIN_SUB.map((item) => (
                        <SidebarMenuSubButton
                          key={item.to}
                          asChild
                          className="h-10 text-base! [&>svg]:size-5"
                          isActive={item.to === '/admin' ? pathname === '/admin' : pathname === item.to}
                        >
                          <NavLink to={item.to}>
                            <item.icon />
                            <span>{item.label}</span>
                          </NavLink>
                        </SidebarMenuSubButton>
                      ))}
                    </SidebarMenuSub>
                  </CollapsibleContent>
                </SidebarMenuItem>
              </Collapsible>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
    </Sidebar>
  )
}
