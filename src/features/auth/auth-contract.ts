import { endpoint } from '@/features/api/endpoint'
import { authOptionsSchema, meSchema } from '@/features/auth/auth-view'

export const usersContract = {
  me: endpoint({
    method: 'GET',
    path: '/users/me',
    tags: ['Account'],
    summary: 'Who is signed in',
  }).output(meSchema),
}

export const authContract = {
  options: endpoint({
    method: 'GET',
    path: '/auth/options',
    tags: ['Account'],
    summary: 'What signing in needs on this server',
    description: 'Anyone can read this, signed in or not.',
    isPublic: true,
  }).output(authOptionsSchema),
}
