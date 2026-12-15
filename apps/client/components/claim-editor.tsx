"use client"

import {
  ACTIONS,
  type Claim,
  claimsForPreset,
  type KeyPreset,
  PermissionUtil,
  PRESETS,
  SUBJECTS,
} from "@linq/shared"
import { Picker } from "@/components/common"

/** Explicit grants stay editable independently, including the three Link types. */
export function ClaimEditor({
  claims,
  onChange,
  disabled = false,
}: {
  claims: Claim[]
  onChange: (claims: Claim[]) => void
  disabled?: boolean
}) {
  const preset = PermissionUtil.presetForClaims(claims) ?? "custom"
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-medium">Claim preset</span>
        <Picker
          value={preset}
          disabled={disabled}
          onChange={(value) => {
            if (value !== "custom") onChange([...claimsForPreset[value as KeyPreset]])
          }}
          options={[
            { value: "custom", label: "Custom claims" },
            ...PRESETS.map((value) => ({ value, label: value })),
          ]}
        />
      </div>
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-xs">
          <caption className="sr-only">
            Permissions by resource and action. Each checked cell grants only that action on that
            resource.
          </caption>
          <thead className="bg-muted">
            <tr>
              <th scope="col" className="p-2 text-left font-medium">
                Resource
              </th>
              {ACTIONS.map((action) => (
                <th scope="col" key={action} className="p-2 text-center font-medium capitalize">
                  {action}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {SUBJECTS.map((subject) => (
              <tr key={subject} className="border-t">
                <th scope="row" className="whitespace-nowrap px-3 text-left font-medium">
                  {subject === "Link"
                    ? "Short links"
                    : subject === "LinkTree"
                      ? "Link Trees"
                      : subject === "Pixel"
                        ? "Pixels"
                        : subject}
                </th>
                {ACTIONS.map((action) => {
                  const checked = claims.some(
                    (claim) => claim.action === action && claim.subject === subject,
                  )
                  return (
                    <td key={action} className="text-center">
                      <label className="flex min-h-10 min-w-10 cursor-pointer items-center justify-center">
                        <input
                          type="checkbox"
                          className="size-4 cursor-pointer accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                          checked={checked}
                          disabled={disabled}
                          aria-label={`${action} ${subject}`}
                          onChange={() =>
                            onChange(
                              checked
                                ? claims.filter(
                                    (claim) => claim.action !== action || claim.subject !== subject,
                                  )
                                : [...claims, { action, subject }],
                            )
                          }
                        />
                      </label>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">
        Links, Link Trees and Pixels have independent claims. Analytics and Visit access also
        require read access to the resources included. An action grants access only where the API
        supports it.
      </p>
    </div>
  )
}
