/**
 * What a request is, which decides how often it may be sent and how much work
 * it counts as: `queue` starts a render or an export, `ai` starts AI jobs,
 * `picture` reads part of a picture, and `default` is everything else.
 */
export type RequestKind = 'default' | 'queue' | 'ai' | 'picture' | 'upload'
