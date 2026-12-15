import type { Link, PixelCreate } from "@linq/shared"
import { apiSlice } from "./api"

export const pixelsApi = apiSlice.injectEndpoints({
  endpoints: (build) => ({
    createPixel: build.mutation<Link, PixelCreate>({
      query: (body) => ({ path: "/v1/pixels", method: "POST", body }),
      invalidatesTags: [{ type: "Link", id: "LIST" }],
    }),
  }),
})

export const { useCreatePixelMutation } = pixelsApi
