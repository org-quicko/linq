"use client"

import {
  type Actor,
  type Claim,
  claimsForPreset,
  type KeyPreset,
  PermissionUtil,
  PRESETS,
} from "@linq/shared"
import { Check, ExternalLink, Eye, EyeOff, Minus, Plus, TriangleAlert } from "lucide-react"
import { type ReactNode, useEffect, useState } from "react"
import { CopyButton, Field, Picker } from "@/components/common"
import { TabShell } from "@/components/patterns"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import {
  type AgentConnection,
  agentAbilities,
  claudeCodeCommand,
  claudeDesktopJson,
  codexToml,
  cursorInstallUrl,
  cursorJson,
  DEFAULT_AGENT_NAME,
  isAgentName,
  isCleartextEndpoint,
  isLocalEndpoint,
  maskKey,
  mcpEndpoint,
  mcpServersJson,
  type Shell,
  shownServerStatus,
  TRY_PROMPT,
} from "../lib/agents"
import { useRun } from "../lib/hooks"
import { activeServer, listServers, type Server } from "../lib/servers"
import { useAppDispatch } from "../lib/store"
import { keysApi, mintKeyOn, useGetMeQuery } from "../lib/store/keys"

type KeySource = "connection" | "other"

const PRESET_OPTIONS = PRESETS.map((preset) => ({ value: preset, label: preset }))
const SHELL_OPTIONS = [
  { value: "posix", label: "macOS / Linux" },
  { value: "powershell", label: "Windows PowerShell" },
]

/**
 * Settings → AI agents: everything an MCP client needs to reach this server,
 * built from the saved connection and never stored. The agent acts with a key,
 * and a key is a principal (resources/docs/adr/0011), so the choice of key is
 * the choice of what the agent may do: this connection's own, one pasted in,
 * or one minted here for the agent alone. See resources/docs/adr/0023.
 */
export function AgentSetup({ actor }: { actor: Actor }) {
  const { data: me } = useGetMeQuery()
  const [server, setServer] = useState<Server | null>(null)
  const [name, setName] = useState(DEFAULT_AGENT_NAME)
  const [source, setSource] = useState<KeySource>("connection")
  const [otherKey, setOtherKey] = useState("")
  /** The claims of a key minted here, so its abilities can be shown; unknown for a pasted one. */
  const [otherClaims, setOtherClaims] = useState<readonly Claim[] | null>(null)
  const [reveal, setReveal] = useState(false)
  /** How the server this page shows stands after changes in another tab. */
  const [status, setStatus] = useState<"current" | "switched" | "gone">("current")

  // Storage is a browser-only thing, so this waits for the client. The server
  // read here is the one this page sets up, for its whole life: every setup
  // pairs its endpoint with its key, and a key is minted on it explicitly. A
  // switch in another tab is only reported, never followed, so it can neither
  // mix two servers nor throw away a key minted here and not yet copied. A
  // server removed, or given a new address or key, stops being offered at all.
  useEffect(() => {
    const shown = activeServer()
    setServer(shown)
    const onStorage = () => {
      if (shown) setStatus(shownServerStatus(shown, listServers(), activeServer()?.id ?? null))
    }
    window.addEventListener("storage", onStorage)
    return () => window.removeEventListener("storage", onStorage)
  }, [])

  if (!server) return null
  if (status === "gone")
    return (
      <p className="rounded-lg border p-4 text-sm text-muted-foreground">
        {server.name} was removed or changed in another tab, so this page no longer offers its key.
        Reload to set up the active server.
      </p>
    )

  const endpoint = mcpEndpoint(server.apiUrl)
  const key = source === "connection" ? server.apiKey : otherKey.trim()
  const nameOk = isAgentName(name)
  const ready = nameOk && key !== ""
  const connection: AgentConnection = { name: nameOk ? name : DEFAULT_AGENT_NAME, endpoint, key }
  const shown: AgentConnection = { ...connection, key: reveal ? key : maskKey(key) }
  const claims = source === "connection" ? actor.claims : otherClaims

  const adoptMinted = (secret: string, preset: KeyPreset) => {
    setSource("other")
    setOtherKey(secret)
    setOtherClaims(claimsForPreset[preset])
  }

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle>Connection</CardTitle>
          <CardDescription>
            The agent reaches this server over MCP and acts with the key you give it.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {status === "switched" ? (
            <p className="rounded-lg border p-3 text-sm text-muted-foreground">
              Another tab switched to a different server. This page still sets up{" "}
              <span className="font-medium text-foreground">{server.name}</span>; reload it to set
              up the other one.
            </p>
          ) : null}
          <Field label="MCP endpoint">
            <div className="flex items-center gap-2 rounded-lg border bg-muted px-3 py-2">
              <code className="flex-1 break-all font-mono text-xs">{endpoint}</code>
              <CopyButton value={endpoint} />
            </div>
          </Field>

          <Field
            label="Name in your client"
            hint="Lowercase letters, digits, - and _. Give each linq server its own name if you connect more than one."
          >
            <Input
              value={name}
              aria-invalid={!nameOk}
              onChange={(event) => setName(event.target.value.trim().toLowerCase())}
            />
          </Field>

          <Field label="Key the agent uses">
            <Picker
              value={source}
              onChange={(value) => setSource(value as KeySource)}
              options={[
                {
                  value: "connection",
                  label: me ? `This connection's key: ${me.name}` : "This connection's key",
                },
                { value: "other", label: "Another key" },
              ]}
            />
          </Field>

          {source === "other" ? (
            <div className="flex flex-col gap-3 rounded-lg border p-3">
              <Field label="API key" hint="Paste a key minted for this agent.">
                <Input
                  type="password"
                  autoComplete="off"
                  placeholder="linq_…"
                  value={otherKey}
                  onChange={(event) => {
                    setOtherKey(event.target.value)
                    setOtherClaims(null)
                  }}
                />
              </Field>
              {PermissionUtil.can.manageKeys(actor) ? (
                <MintAgentKey server={server} agentName={connection.name} onMinted={adoptMinted} />
              ) : null}
            </div>
          ) : null}

          <Capabilities claims={claims} />

          {isCleartextEndpoint(endpoint) ? (
            <p className="flex items-start gap-2 rounded-lg border border-destructive/40 p-3 text-sm text-destructive">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" />
              This server is not served over HTTPS, so the key would cross the network unencrypted.
              Put it behind HTTPS before connecting an agent.
            </p>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Set up your client</CardTitle>
          <CardDescription>
            Each setup carries the key. The key is masked here; Copy copies the real one.
          </CardDescription>
          <CardAction>
            <Button
              variant="ghost"
              size="xs"
              className="cursor-pointer"
              disabled={!key}
              onClick={() => setReveal((value) => !value)}
            >
              {reveal ? <EyeOff /> : <Eye />}
              {reveal ? "Hide key" : "Show key"}
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent>
          {ready ? (
            <ClientTabs connection={connection} shown={shown} />
          ) : (
            <p className="text-sm text-muted-foreground">
              {nameOk ? "Paste or create a key above to see the setup." : "Fix the name above."}
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Try it</CardTitle>
          <CardDescription>Once your client lists the server, ask it:</CardDescription>
        </CardHeader>
        <CardContent>
          <Snippet text={TRY_PROMPT} />
        </CardContent>
      </Card>

      <p className="text-xs text-muted-foreground">
        Keep copied commands and config files private: they contain the key. To cut an agent off,
        revoke its key under Keys. Purging, API keys and domain changes are never available over
        MCP.
      </p>
    </div>
  )
}

/** One tab per client, each a paste-ready setup for it. */
function ClientTabs({
  connection,
  shown,
}: {
  connection: AgentConnection
  shown: AgentConnection
}) {
  const [shell, setShell] = useState<Shell>("posix")
  const local = isLocalEndpoint(connection.endpoint)

  return (
    <TabShell
      basePath="/settings/agents/"
      defaultTab="claude-code"
      tabs={[
        {
          value: "claude-code",
          label: "Claude Code",
          content: (
            <Steps>
              <Field label="Your shell">
                <Picker
                  className="w-56"
                  value={shell}
                  onChange={(value) => setShell(value as Shell)}
                  options={SHELL_OPTIONS}
                />
              </Field>
              <Step>Run this in a terminal. Running it again switches the name to this setup.</Step>
              <Snippet
                text={claudeCodeCommand(shown, shell)}
                copy={claudeCodeCommand(connection, shell)}
              />
              <Step>
                Then run <code className="font-mono">/mcp</code> in Claude Code to check it is
                connected.
              </Step>
            </Steps>
          ),
        },
        {
          value: "codex",
          label: "Codex",
          content: (
            <Steps>
              <Step>
                Add this table to <code className="font-mono">~/.codex/config.toml</code>, keeping
                your other servers, then restart Codex. The CLI, app and IDE extensions share it.
              </Step>
              <Snippet text={codexToml(shown)} copy={codexToml(connection)} />
            </Steps>
          ),
        },
        {
          value: "cursor",
          label: "Cursor",
          content: (
            <Steps>
              <div>
                {/* Built on click, never an href: the link carries the key, and a
                    copyable link address would hand it out unmasked. */}
                <Button
                  size="sm"
                  className="cursor-pointer"
                  onClick={() => window.location.assign(cursorInstallUrl(connection))}
                >
                  Add to Cursor
                  <ExternalLink className="size-3.5" />
                </Button>
              </div>
              <Step>
                Approve Cursor's install prompt. Or merge this into{" "}
                <code className="font-mono">~/.cursor/mcp.json</code> yourself:
              </Step>
              <Snippet text={cursorJson(shown)} copy={cursorJson(connection)} />
            </Steps>
          ),
        },
        {
          value: "claude-desktop",
          label: "Claude Desktop",
          content: (
            <Steps>
              <Step>
                Open Settings → Developer → Edit Config, merge this into{" "}
                <code className="font-mono">claude_desktop_config.json</code>, and restart Claude
                Desktop. It runs the <code className="font-mono">mcp-remote</code> bridge, so
                Node.js must be installed.
              </Step>
              <Snippet text={claudeDesktopJson(shown)} copy={claudeDesktopJson(connection)} />
              {local ? (
                <Step>
                  This server is on this computer, which only a local bridge like this one can
                  reach.
                </Step>
              ) : null}
              {isCleartextEndpoint(connection.endpoint) ? (
                <Step>
                  The bridge refuses plain http to another machine, so it will not send the key
                  unencrypted. Serve linq over HTTPS first.
                </Step>
              ) : null}
            </Steps>
          ),
        },
        {
          value: "other",
          label: "Other clients",
          content: (
            <Steps>
              <Step>
                Most MCP clients read this shape. For the MCP Inspector, save it as a file and run{" "}
                <code className="font-mono">
                  npx @modelcontextprotocol/inspector --config &lt;file&gt;
                </code>
                .
              </Step>
              <Snippet text={mcpServersJson(shown)} copy={mcpServersJson(connection)} />
              <Step>
                A client that runs in a browser sends an Origin, which the server refuses unless it
                is listed in <code className="font-mono">LINQ_MCP_ALLOWED_ORIGINS</code>.
              </Step>
            </Steps>
          ),
        },
      ]}
    />
  )
}

/** What a key can do over MCP, from the same rules the server applies. */
function Capabilities({ claims }: { claims: readonly Claim[] | null }) {
  if (!claims)
    return (
      <p className="text-xs text-muted-foreground">
        The agent can do whatever that key's claims allow; its tool list follows them.
      </p>
    )

  const can = agentAbilities(claims)
  const rows: [string, boolean][] = [
    [can.reads.length ? `Read ${can.reads.join(", ")}` : "Read nothing", can.reads.length > 0],
    ["Create links", can.createLinks],
    ["Edit links, their rules and QR codes", can.editLinks],
    ["Archive and restore links", can.archiveLinks],
  ]

  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm text-foreground">With this key, the agent can</span>
      <ul className="flex flex-col gap-1 text-sm">
        {rows.map(([label, allowed]) => (
          <li
            key={label}
            className={
              allowed ? "flex items-center gap-2" : "flex items-center gap-2 text-muted-foreground"
            }
          >
            {allowed ? <Check className="size-3.5" /> : <Minus className="size-3.5" />}
            {label}
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * Mints a key for the agent alone, so it never carries this connection's own
 * access. The request is bound to the server this page sets up, never to
 * whichever happens to be active, so a key is always minted on the server its
 * setup points at.
 */
function MintAgentKey({
  server,
  agentName,
  onMinted,
}: {
  server: Server
  agentName: string
  onMinted: (secret: string, preset: KeyPreset) => void
}) {
  const dispatch = useAppDispatch()
  const [preset, setPreset] = useState<KeyPreset>("editor")
  const { run, saving } = useRun()

  return (
    <div className="flex flex-wrap items-end gap-2">
      <Field label="Or create one for this agent" hint="Shown once: it is in the setup below.">
        <Picker
          className="w-32"
          value={preset}
          onChange={(value) => setPreset(value as KeyPreset)}
          options={PRESET_OPTIONS}
        />
      </Field>
      <Button
        size="sm"
        variant="outline"
        className="mb-6 cursor-pointer"
        disabled={saving}
        onClick={() =>
          run(() => mintKeyOn(server, { name: `AI agent (${agentName})`, preset }), {
            success: "Key created for the agent.",
            fallback: "Could not create a key.",
            onSuccess: (created) => {
              dispatch(keysApi.util.invalidateTags([{ type: "Key", id: "LIST" }]))
              onMinted(created.secret, preset)
            },
          })
        }
      >
        <Plus className="size-3.5" />
        Create key
      </Button>
    </div>
  )
}

/** A paste-ready block: shows `text`, copies `copy` (the unmasked version) when given. */
function Snippet({ text, copy }: { text: string; copy?: string }) {
  return (
    <div className="relative rounded-lg border bg-muted">
      <pre className="overflow-x-auto p-3 pr-20 font-mono text-xs leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
        {text}
      </pre>
      <div className="absolute top-1.5 right-1.5">
        <CopyButton value={copy ?? text} label="Copy" />
      </div>
    </div>
  )
}

function Steps({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-3 pt-2">{children}</div>
}

function Step({ children }: { children: ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>
}
