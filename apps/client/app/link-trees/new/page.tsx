"use client"

import { PermissionUtil } from "@linq/shared"
import { useSearchParams } from "next/navigation"
import { Suspense } from "react"
import { AppShell } from "@/components/app-shell"
import { LinkTreeEditor } from "@/components/link-tree-editor"

/** Create a Link Tree; `?from=<id>` starts from a copy of that one (Duplicate). */
export default function NewLinkTreePage() {
  return (
    <AppShell requires={PermissionUtil.can.createLinkTree}>
      {() => (
        <Suspense>
          <NewLinkTree />
        </Suspense>
      )}
    </AppShell>
  )
}

function NewLinkTree() {
  const from = useSearchParams().get("from") ?? undefined
  return <LinkTreeEditor key={from ?? "new"} mode="create" id={from} />
}
