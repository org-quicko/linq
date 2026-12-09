"use client"

import { Suspense } from "react"
import { AgentSetup } from "@/components/agent-setup"
import { AppShell } from "@/components/app-shell"
import { PageHeader, SettingsNav } from "@/components/patterns"

/**
 * Connects an AI agent (Claude Code, Codex, Cursor, Claude Desktop, any MCP
 * client) to this server's `/api/mcp`. Every key may connect one; what the
 * agent can then do follows that key's claims. See resources/docs/adr/0023.
 */
export default function AgentsPage() {
  return (
    <AppShell>
      {(actor) => (
        <div className="no-scrollbar flex h-full min-h-0 flex-col overflow-y-auto px-7 py-6">
          <SettingsNav actor={actor}>
            <div className="flex max-w-3xl flex-col gap-4">
              <PageHeader
                title="AI agents"
                description="Let Claude, Codex, Cursor or any MCP client work with this server's links and analytics."
              />
              {/* The client tabs keep their choice in ?tab=, read through useSearchParams. */}
              <Suspense fallback={null}>
                <AgentSetup actor={actor} />
              </Suspense>
            </div>
          </SettingsNav>
        </div>
      )}
    </AppShell>
  )
}
