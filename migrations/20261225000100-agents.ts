import type { Knex } from 'knex'

import type { Migration } from './index.ts'

/** Every table here, in the order they can be dropped. */
const TABLES = [
  'oauthClientAssertion',
  'oauthConsent',
  'oauthAccessToken',
  'oauthRefreshToken',
  'oauthClientResource',
  'oauthResource',
  'oauthClient',
  'jwks',
]

/**
 * What Better Auth's OAuth server keeps, for agents over MCP (decision 23 of
 * the API design): the keys tokens are signed with, the agents that asked to
 * sign in, what each person approved, and the tokens given. The names and
 * columns are Better Auth's own, but for `lastUsedAt` of an approval, which is
 * ours. Everything of a person or an agent goes with them.
 */
export const agentsMigration: Migration = {
  name: '20261225000100-agents',
  async up(database: Knex) {
    await database.schema.createTable('jwks', (table) => {
      table.text('id').primary()
      table.text('publicKey').notNullable()
      table.text('privateKey').notNullable()
      table.timestamp('createdAt', { useTz: true }).notNullable()
      table.timestamp('expiresAt', { useTz: true })
      table.text('alg')
      table.text('crv')
    })
    await database.schema.createTable('oauthClient', (table) => {
      table.text('id').primary()
      table.text('clientId').notNullable().unique()
      for (const name of ['clientSecret', 'clientDiscoveryId']) table.text(name)
      for (const name of ['disabled', 'skipConsent', 'enableEndSession']) {
        table.boolean(name)
      }
      table.text('subjectType')
      table.jsonb('scopes')
      table.jsonb('clientCredentialsScopes')
      table.text('userId').references('id').inTable('user').onDelete('CASCADE')
      table.timestamp('createdAt', { useTz: true })
      table.timestamp('updatedAt', { useTz: true }).index()
      for (const name of ['name', 'uri', 'icon']) table.text(name)
      table.jsonb('contacts')
      for (const name of [
        'tos',
        'policy',
        'softwareId',
        'softwareVersion',
        'softwareStatement',
      ]) {
        table.text(name)
      }
      table.jsonb('redirectUris').notNullable()
      table.jsonb('postLogoutRedirectUris')
      table.text('backchannelLogoutUri')
      table.boolean('backchannelLogoutSessionRequired')
      for (const name of [
        'tokenEndpointAuthMethod',
        'applicationType',
        'jwks',
        'jwksUri',
      ]) {
        table.text(name)
      }
      table.jsonb('grantTypes')
      table.jsonb('responseTypes')
      table.boolean('requirePKCE')
      table.boolean('dpopBoundAccessTokens')
      table.text('referenceId')
      table.jsonb('metadata')
      table.index(['userId'])
    })
    await database.schema.createTable('oauthResource', (table) => {
      table.text('id').primary()
      table.text('identifier').notNullable().unique()
      table.text('name').notNullable()
      table.integer('accessTokenTtl')
      table.integer('refreshTokenTtl')
      table.text('signingAlgorithm')
      table.text('signingKeyId')
      table.jsonb('allowedScopes')
      table.jsonb('customClaims')
      table.boolean('dpopBoundAccessTokensRequired')
      table.boolean('disabled')
      table.timestamp('createdAt', { useTz: true })
      table.timestamp('updatedAt', { useTz: true })
      table.integer('policyVersion')
      table.jsonb('metadata')
    })
    await database.schema.createTable('oauthClientResource', (table) => {
      table.text('id').primary()
      ofClient(table)
      table
        .text('resourceId')
        .notNullable()
        .references('identifier')
        .inTable('oauthResource')
        .onDelete('CASCADE')
      table.jsonb('metadata')
      table.timestamp('createdAt', { useTz: true })
      table.unique(['clientId', 'resourceId'])
      table.index(['resourceId'])
    })
    await database.schema.createTable('oauthRefreshToken', (table) => {
      token(table)
      table.timestamp('rotatedAt', { useTz: true })
      table.text('rotationReplayResponse')
      table.timestamp('rotationReplayExpiresAt', { useTz: true })
      table.timestamp('authTime', { useTz: true })
    })
    await database.schema.createTable('oauthAccessToken', (table) => {
      token(table)
      table
        .text('refreshId')
        .references('id')
        .inTable('oauthRefreshToken')
        .onDelete('CASCADE')
      table.index(['refreshId'])
    })
    await database.schema.createTable('oauthConsent', (table) => {
      table.text('id').primary()
      ofClient(table)
      table.text('userId').references('id').inTable('user').onDelete('CASCADE')
      table.text('referenceId')
      table.jsonb('resources')
      table.jsonb('requestedUserInfoClaims')
      table.jsonb('scopes').notNullable()
      table.timestamp('createdAt', { useTz: true }).notNullable()
      table.timestamp('updatedAt', { useTz: true }).notNullable()
      table.timestamp('lastUsedAt', { useTz: true })
      table.unique(['userId', 'clientId'])
      table.index(['clientId'])
    })
    await database.schema.createTable('oauthClientAssertion', (table) => {
      table.text('id').primary()
      table.timestamp('expiresAt', { useTz: true }).notNullable().index()
    })
  },
  async down(database: Knex) {
    for (const table of TABLES) await database.schema.dropTableIfExists(table)
  },
}

/** Whose agent it is about. */
function ofClient(table: Knex.CreateTableBuilder): void {
  table
    .text('clientId')
    .notNullable()
    .references('clientId')
    .inTable('oauthClient')
    .onDelete('CASCADE')
}

/** What every token has; a token itself is kept only as a hash. */
function token(table: Knex.CreateTableBuilder): void {
  table.text('id').primary()
  table.text('token').notNullable().unique()
  ofClient(table)
  table
    .text('sessionId')
    .references('id')
    .inTable('session')
    .onDelete('SET NULL')
  table.text('userId').references('id').inTable('user').onDelete('CASCADE')
  table.text('referenceId')
  table.text('authorizationCodeId').index()
  table.jsonb('resources')
  table.jsonb('requestedUserInfoClaims')
  table.timestamp('expiresAt', { useTz: true }).notNullable().index()
  table.timestamp('createdAt', { useTz: true }).notNullable()
  table.timestamp('revoked', { useTz: true })
  table.jsonb('confirmation')
  table.jsonb('scopes').notNullable()
  table.index(['clientId'])
  table.index(['sessionId'])
  table.index(['userId'])
}
