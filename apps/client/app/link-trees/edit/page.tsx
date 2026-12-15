"use client"

import { PermissionUtil } from "@linq/shared"
import { useRouter, useSearchParams } from "next/navigation"
import { Suspense, useEffect } from "react"
import { AppShell } from "@/components/app-shell"
import { LinkTreeEditor } from "@/components/link-tree-editor"

/** Edit the Link Tree named by `?id=`. With no id there is nothing to edit, so back to the list. */
export default function EditLinkTreePage() {
  return (
    <AppShell requires={PermissionUtil.can.editLinkTree}>
      {() => (
        <Suspense>
          <EditLinkTree />
        </Suspense>
      )}
    </AppShell>
  )
}

function EditLinkTree() {
  const router = useRouter()
  const id = useSearchParams().get("id")

  useEffect(() => {
    if (!id) router.replace("/link-trees/")
  }, [id, router])

  return id ? <LinkTreeEditor key={id} mode="edit" id={id} /> : null
}
