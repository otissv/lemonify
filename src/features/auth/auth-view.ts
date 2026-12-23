import { z } from 'zod'

/** The person who is signed in. */
export const meSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
})

export type Me = z.infer<typeof meSchema>

export const authOptionsSchema = z.object({
  /** Whether accounts are confirmed and passwords reset by email. */
  emailEnabled: z.boolean(),
})

export type AuthOptions = z.infer<typeof authOptionsSchema>
