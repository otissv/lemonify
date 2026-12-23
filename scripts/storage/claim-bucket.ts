/**
 * `pnpm bucket:claim <bucket>`: gives the bucket in the settings to the
 * database in the settings, for a bucket that was moved to another database on
 * purpose. Everything else refuses a bucket that belongs to another database
 * (decision 29, "Tie each bucket to its database?").
 */
import { runCli } from '../images/cli.ts'
import { connectDatabase } from '../../src/server/compose/database.ts'
import { loadConfig } from '../../src/server/config/config.ts'
import { readEnvironment } from '../../src/server/config/environment.ts'
import { PostgresDatabaseIdentityDao } from '../../src/server/dao/postgres/database-identity-dao.ts'
import { claimBucket } from '../../src/server/storage/bucket-owner.ts'

async function main(): Promise<void> {
  const config = loadConfig(readEnvironment())
  const database = await connectDatabase(config.database)
  try {
    const identity = await new PostgresDatabaseIdentityDao(database).read()
    const before = await claimBucket(config.r2, identity, process.argv[2])
    const whose = before === undefined ? '' : ` It was ${before.name}'s.`
    console.log(
      `The bucket ${config.r2.bucket} now belongs to the database ${identity.name}.${whose}`,
    )
  } finally {
    await database.destroy()
  }
}

await runCli(main, { json: false })
