import { FileJson, Link2, Server, Settings, Wrench } from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";

export type ActiveMenu = "links" | "servers" | "json-diff" | "settings";

interface AppSidebarProps {
  activeMenu: ActiveMenu;
  onSelectMenu: (menu: ActiveMenu) => void;
}

export function AppSidebar({ activeMenu, onSelectMenu }: AppSidebarProps) {
  const activePillClass =
    "data-[active=true]:bg-sidebar-accent bg-sidebar-accent font-medium text-sidebar-foreground hover:bg-sidebar-accent";

  const baseRowClass =
    "h-10 gap-3 rounded-[10px] px-3 text-[14px] leading-[20px] font-normal text-sidebar-foreground/90 hover:bg-sidebar-accent/55 hover:text-sidebar-foreground [&>svg]:size-[17px] [&>svg]:stroke-[1.65]";

  const topItems: { id: ActiveMenu; label: string; icon: typeof Link2 }[] = [
    { id: "links", label: "Links", icon: Link2 },
    { id: "servers", label: "Servers", icon: Server },
    { id: "json-diff", label: "JSON Diff", icon: FileJson },
  ];

  return (
    <Sidebar variant="inset" collapsible="icon">
      <SidebarHeader className="flex h-14 flex-row items-center px-3 py-0 md:mt-2 group-data-[collapsible=icon]:justify-start group-data-[collapsible=icon]:px-3">
        <div className="flex w-full items-center justify-between gap-2 rounded-lg px-1.5 group-data-[collapsible=icon]:w-auto group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0">
          <div className="flex min-w-0 items-center gap-2.5 group-data-[collapsible=icon]:hidden">
            <div className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground shadow-2xs">
              <Wrench className="size-3.5" />
            </div>
            <span className="truncate text-[14px] font-semibold tracking-tight text-sidebar-foreground">
              Utility
            </span>
          </div>
          <SidebarTrigger className="size-8 shrink-0 text-sidebar-foreground/70 hover:text-sidebar-foreground" />
        </div>
      </SidebarHeader>

      <SidebarContent className="px-2.5 py-2">
        <SidebarGroup className="p-0.5">
          <SidebarGroupContent>
            <SidebarMenu className="gap-1">
              {topItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeMenu === item.id;
                return (
                  <SidebarMenuItem key={item.id}>
                    <SidebarMenuButton
                      isActive={isActive}
                      tooltip={item.label}
                      onClick={() => onSelectMenu(item.id)}
                      className={cn(baseRowClass, isActive && activePillClass)}
                    >
                      <Icon
                        className={cn(
                          "size-[17px]",
                          isActive
                            ? "text-sidebar-foreground"
                            : "text-sidebar-foreground/75"
                        )}
                      />
                      <span>{item.label}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter className="border-t border-sidebar-border/80 px-2.5 py-2.5">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              isActive={activeMenu === "settings"}
              tooltip="Settings"
              onClick={() => onSelectMenu("settings")}
              className={cn(
                baseRowClass,
                activeMenu === "settings" && activePillClass
              )}
            >
              <Settings
                className={cn(
                  "size-[17px]",
                  activeMenu === "settings"
                    ? "text-sidebar-foreground"
                    : "text-sidebar-foreground/75"
                )}
              />
              <span>Settings</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}
