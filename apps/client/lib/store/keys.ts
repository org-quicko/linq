import type { ApiKey, ApiKeyCreated, ApiKeySummary, KeyPreset, Page } from "@linq/shared"
import { api, qs } from "../api"
import type { Server } from "../servers"
import { apiSlice } from "./api"

/** The calling key. There is no user behind it — see resources/docs/adr/0011. */
export type Me = ApiKey

export const keysApi = apiSlice.injectEndpoints({
  endpoints: (build) => ({
    getMe: build.query<Me, void>({
      query: () => ({ path: "/v1/me" }),
    }),

    /** Keys without management claims receive the safe summary shape. */
    listKeys: build.query<Page<ApiKey | ApiKeySummary>, { limit?: number }>({
      query: (params) => ({ path: `/v1/keys${qs(params)}` }),
      providesTags: (result) =>
        result
          ? [
              ...result.data.map((key) => ({ type: "Key" as const, id: key.id })),
              { type: "Key" as const, id: "LIST" },
            ]
          : [{ type: "Key" as const, id: "LIST" }],
    }),

    mintKey: build.mutation<
      ApiKeyCreated,
      { name: string; preset: KeyPreset; expires_at?: string | null }
    >({
      query: (body) => ({ path: "/v1/keys", method: "POST", body }),
      invalidatesTags: [{ type: "Key", id: "LIST" }],
    }),

    updateKey: build.mutation<ApiKey, { id: string; body: Record<string, unknown> }>({
      query: ({ id, body }) => ({ path: `/v1/keys/${id}`, method: "PATCH", body }),
      invalidatesTags: (_result, _error, { id }) => [
        { type: "Key", id },
        { type: "Key", id: "LIST" },
      ],
    }),

    revokeKey: build.mutation<void, string>({
      query: (id) => ({ path: `/v1/keys/${id}`, method: "DELETE" }),
      invalidatesTags: (_result, _error, id) => [
        { type: "Key", id },
        { type: "Key", id: "LIST" },
      ],
    }),
  }),
})

export const {
  useGetMeQuery,
  useListKeysQuery,
  useMintKeyMutation,
  useUpdateKeyMutation,
  useRevokeKeyMutation,
} = keysApi

/**
 * Mints a key on one particular saved server, whichever is active. Kept out of
 * RTK Query on purpose: a mutation's arguments are recorded in Redux action
 * history, and the server's own key must not be. The caller invalidates the
 * key list afterwards.
 *
 * @param server - The server to mint on, with the key that authorizes it.
 * @param body - The new key's name and claim preset.
 * @returns The created key, its secret included once.
 */
export function mintKeyOn(
  server: Server,
  body: { name: string; preset: KeyPreset },
): Promise<ApiKeyCreated> {
  return api<ApiKeyCreated>("/v1/keys", { method: "POST", body: JSON.stringify(body), server })
}
