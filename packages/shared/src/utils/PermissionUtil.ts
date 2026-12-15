import { createMongoAbility } from "@casl/ability"
import { claimsForPreset, LINK_TYPES, PRESETS } from "../constants/index.ts"
import { claimsSchema } from "../schemas/index.ts"
import type {
  Action,
  Actor,
  AppAbility,
  Claim,
  KeyPreset,
  LinkType,
  Subject,
} from "../types/index.ts"

/** Permission rules both the API and the Client UI evaluate, through CASL. */
export class PermissionUtil {
  static subjectForType(type: LinkType): Subject {
    return type === "tree" ? "LinkTree" : type === "pixel" ? "Pixel" : "Link"
  }

  static canResource(actor: Actor, action: Action, type: LinkType): boolean {
    return PermissionUtil.defineAbility(actor.claims).can(
      action,
      PermissionUtil.subjectForType(type),
    )
  }

  static resourceTypes(actor: Actor, action: Action = "read"): LinkType[] {
    return LINK_TYPES.filter((type) => PermissionUtil.canResource(actor, action, type))
  }

  /** Builds the same capability-only CASL ability on the API and in the Client UI. */
  static defineAbility(claims: readonly Claim[]): AppAbility {
    return createMongoAbility<AppAbility>([...claims])
  }

  static claimsEqual(left: readonly Claim[], right: readonly Claim[]): boolean {
    return (
      left.length === right.length &&
      left.every((claim) =>
        right.some((other) => claim.action === other.action && claim.subject === other.subject),
      )
    )
  }

  static presetForClaims(claims: readonly Claim[]): KeyPreset | null {
    return (
      PRESETS.find((preset) => PermissionUtil.claimsEqual(claims, claimsForPreset[preset])) ?? null
    )
  }

  /**
   * The inverse of `presetForClaims`: a request names either a preset or an
   * explicit claim list, and this is the list either way.
   */
  static resolveClaims(input: { preset?: KeyPreset; claims?: unknown }): Claim[] {
    return input.preset ? [...claimsForPreset[input.preset]] : claimsSchema.parse(input.claims)
  }

  /** Compatibility-shaped UI helpers, each evaluated by CASL. */
  static readonly can = {
    readLink: (actor: Actor): boolean => PermissionUtil.canResource(actor, "read", "redirect"),
    readLinkTree: (actor: Actor): boolean => PermissionUtil.canResource(actor, "read", "tree"),
    createLinkTree: (actor: Actor): boolean => PermissionUtil.canResource(actor, "create", "tree"),
    editLinkTree: (actor: Actor): boolean => PermissionUtil.canResource(actor, "update", "tree"),
    archiveLinkTree: (actor: Actor): boolean =>
      PermissionUtil.canResource(actor, "archive", "tree"),
    readPixel: (actor: Actor): boolean => PermissionUtil.canResource(actor, "read", "pixel"),
    readAnalytics: (actor: Actor): boolean =>
      PermissionUtil.defineAbility(actor.claims).can("read", "Analytics"),
    archives: (actor: Actor): boolean =>
      PermissionUtil.resourceTypes(actor).some(
        (type) =>
          PermissionUtil.canResource(actor, "restore", type) ||
          PermissionUtil.canResource(actor, "purge", type),
      ),
    createLink: (actor: Actor): boolean =>
      PermissionUtil.defineAbility(actor.claims).can("create", "Link"),
    editLink: (actor: Actor): boolean =>
      PermissionUtil.defineAbility(actor.claims).can("update", "Link"),
    archiveLink: (actor: Actor): boolean =>
      PermissionUtil.defineAbility(actor.claims).can("archive", "Link"),
    purge: (actor: Actor): boolean =>
      PermissionUtil.defineAbility(actor.claims).can("purge", "Link"),
    manageDomains: (actor: Actor): boolean =>
      PermissionUtil.defineAbility(actor.claims).can("create", "Domain"),
    manageKeys: (actor: Actor): boolean =>
      PermissionUtil.defineAbility(actor.claims).can("create", "Key"),
    changeRoleOf: (actor: Actor, targetKeyId: string): boolean =>
      PermissionUtil.defineAbility(actor.claims).can("update", "Key") &&
      actor.keyId !== targetKeyId,
    revokeKey: (actor: Actor, targetKeyId: string): boolean =>
      PermissionUtil.defineAbility(actor.claims).can("delete", "Key") &&
      actor.keyId !== targetKeyId,
  }
}
