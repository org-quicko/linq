"use client"

import type { Link } from "@linq/shared"
import { CalendarIcon } from "lucide-react"
import { useState } from "react"
import { Field } from "@/components/common"
import { ExpiryField, ShortLinkField, ToggleSection } from "@/components/link-form-dialog"
import { TagPicker } from "@/components/tag-picker"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { fromDatetimeLocal, toDatetimeLocal } from "@/lib/api"
import { useRun } from "@/lib/hooks"
import { randomSlug } from "@/lib/slug"
import { useListDomainsQuery } from "@/lib/store/domains"
import { useUpdateLinkMutation } from "@/lib/store/links"
import { useCreatePixelMutation } from "@/lib/store/pixels"

/** The Link dialog's layout without its redirect settings. Addresses are immutable after creation. */
export function PixelFormDialog({
  pixel,
  onClose,
  onSaved,
}: {
  pixel?: Link
  onClose: () => void
  onSaved: (pixel: Link) => void
}) {
  const mode = pixel ? "edit" : "create"
  const domains = useListDomainsQuery({ limit: 200 })
  const activeDomains = (domains.data?.data ?? []).filter((domain) => domain.status === "active")
  const [createPixel] = useCreatePixelMutation()
  const [updatePixel] = useUpdateLinkMutation()
  const { run, saving } = useRun()

  const [domain_id, setDomainId] = useState(pixel?.domain_id ?? "")
  const [slug, setSlug] = useState(pixel?.slug ?? randomSlug())
  const [name, setName] = useState(pixel?.name ?? "")
  const [description, setDescription] = useState(pixel?.description ?? "")
  const [tags, setTags] = useState<string[]>(pixel?.tags ?? [])
  const [expires_at, setExpiresAt] = useState(() => toDatetimeLocal(pixel?.expires_at ?? null))
  const [expiryOpen, setExpiryOpen] = useState(!!pixel?.expires_at)

  const chosenDomain = pixel ? pixel.domain_id : domain_id || activeDomains[0]?.id || ""
  const noDomain = !pixel && !domains.isLoading && !activeDomains.length

  function submit() {
    const shared = {
      name: name.trim(),
      description: description.trim() || null,
      tags,
      expires_at: expiryOpen ? fromDatetimeLocal(expires_at) : null,
    }
    return run(
      () =>
        pixel
          ? updatePixel({ id: pixel.id, body: shared }).unwrap()
          : createPixel({
              ...shared,
              description: shared.description ?? undefined,
              domain_id: chosenDomain,
              slug: slug.trim().replace(/^\/+|\/+$/g, "") || undefined,
            }).unwrap(),
      {
        success: pixel ? "Saved." : "Pixel created.",
        fallback: pixel ? "Could not save." : "Could not create the pixel.",
        onSuccess: onSaved,
      },
    )
  }

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next && !saving) onClose()
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{pixel ? "Edit pixel" : "Create pixel"}</DialogTitle>
        </DialogHeader>

        <div className="no-scrollbar -m-1 flex max-h-[70vh] flex-col gap-3 overflow-y-auto p-1">
          <Field
            label="Image address"
            hint={
              pixel
                ? "Image addresses can't be changed after creation — embedded copies would stop working."
                : noDomain
                  ? "Add an active domain in Settings before creating a pixel."
                  : undefined
            }
          >
            <ShortLinkField
              mode={mode}
              domain_host={pixel?.domain_host}
              domain_id={chosenDomain}
              domains={activeDomains}
              onDomainChange={setDomainId}
              slug={slug}
              onSlugChange={setSlug}
            />
          </Field>

          <Field label="Name">
            <Input
              autoFocus
              maxLength={200}
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="December newsletter"
            />
          </Field>

          <Field label="Description">
            <Input
              maxLength={500}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </Field>

          <Field label="Tags">
            <TagPicker value={tags} onChange={setTags} creatable placeholder="No tags" />
          </Field>

          <ToggleSection
            icon={<CalendarIcon className="size-3.5" />}
            label="Expiry date"
            open={expiryOpen}
            onOpenChange={setExpiryOpen}
          >
            <ExpiryField value={expires_at} onChange={setExpiresAt} />
          </ToggleSection>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" disabled={saving} onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" disabled={saving || !name.trim() || !chosenDomain} onClick={submit}>
            {pixel ? "Save changes" : "Create pixel"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
