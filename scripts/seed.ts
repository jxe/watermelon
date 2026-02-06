// Seed script: inserts example data into a real Postgres database.
// Run with: npm run db:seed

import 'dotenv/config'
import { PrismaClient } from '../generated/prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'

const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL!,
})
const prisma = new PrismaClient({ adapter })

async function main() {
  // Clean existing data (reverse order for FK constraints)
  await prisma.message.deleteMany()
  await prisma.membership.deleteMany()
  await prisma.channel.deleteMany()
  await prisma.workspace.deleteMany()
  await prisma.user.deleteMany()

  // Users
  await prisma.user.create({
    data: { id: 'u1', name: 'Alice Chen', avatar: 'AC', status: 'Building something cool' },
  })
  await prisma.user.create({
    data: { id: 'u2', name: 'Bob Martinez', avatar: 'BM', status: 'In a meeting' },
  })
  await prisma.user.create({
    data: { id: 'u3', name: 'Carol Singh', avatar: 'CS', status: null },
  })
  await prisma.user.create({
    data: { id: 'u4', name: 'Dan Kim', avatar: 'DK', status: 'On vacation' },
  })

  // Workspace
  await prisma.workspace.create({
    data: { id: 'ws1', name: 'Acme Engineering' },
  })

  // Channels
  await prisma.channel.create({
    data: { id: 'ch-general', workspaceId: 'ws1', name: 'general', topic: 'Company-wide announcements and random chatter' },
  })
  await prisma.channel.create({
    data: { id: 'ch-engineering', workspaceId: 'ws1', name: 'engineering', topic: 'Technical discussions' },
  })
  await prisma.channel.create({
    data: { id: 'ch-random', workspaceId: 'ws1', name: 'random', topic: null },
  })

  // Memberships
  await prisma.membership.create({ data: { id: 'mem1', workspaceId: 'ws1', userId: 'u1', role: 'admin' } })
  await prisma.membership.create({ data: { id: 'mem2', workspaceId: 'ws1', userId: 'u2', role: 'member' } })
  await prisma.membership.create({ data: { id: 'mem3', workspaceId: 'ws1', userId: 'u3', role: 'member' } })
  await prisma.membership.create({ data: { id: 'mem4', workspaceId: 'ws1', userId: 'u4', role: 'member' } })

  // Messages in #general
  await prisma.message.create({
    data: { id: 'msg1', channelId: 'ch-general', authorId: 'u1', body: 'Hey everyone! Welcome to the new workspace.', createdAt: new Date('2026-02-03T09:00:00Z') },
  })
  await prisma.message.create({
    data: { id: 'msg2', channelId: 'ch-general', authorId: 'u2', body: 'Thanks Alice! Excited to be here.', createdAt: new Date('2026-02-03T09:05:00Z') },
  })
  await prisma.message.create({
    data: { id: 'msg3', channelId: 'ch-general', authorId: 'u3', body: 'Same! Looking forward to shipping some great stuff together.', createdAt: new Date('2026-02-03T09:12:00Z') },
  })
  await prisma.message.create({
    data: { id: 'msg4', channelId: 'ch-general', authorId: 'u4', body: 'Quick reminder: standup is at 10am daily.', createdAt: new Date('2026-02-03T09:30:00Z') },
  })

  // Messages in #engineering
  await prisma.message.create({
    data: { id: 'msg5', channelId: 'ch-engineering', authorId: 'u1', body: 'Just pushed a big refactor to the query planner. Can someone review?', createdAt: new Date('2026-02-04T14:00:00Z') },
  })
  await prisma.message.create({
    data: { id: 'msg6', channelId: 'ch-engineering', authorId: 'u2', body: "On it — I'll take a look after lunch.", createdAt: new Date('2026-02-04T14:10:00Z') },
  })
  await prisma.message.create({
    data: { id: 'msg7', channelId: 'ch-engineering', authorId: 'u3', body: 'The streaming SSR approach is working really well. Frame components resolve concurrently!', createdAt: new Date('2026-02-04T15:00:00Z') },
  })

  // Messages in #random
  await prisma.message.create({
    data: { id: 'msg8', channelId: 'ch-random', authorId: 'u4', body: 'Anyone want to grab lunch?', createdAt: new Date('2026-02-05T12:00:00Z') },
  })
  await prisma.message.create({
    data: { id: 'msg9', channelId: 'ch-random', authorId: 'u2', body: "I'm in! Tacos?", createdAt: new Date('2026-02-05T12:02:00Z') },
  })

  console.log('Seed data inserted successfully.')
}

main()
  .then(async () => {
    await prisma.$disconnect()
  })
  .catch(async (e) => {
    console.error(e)
    await prisma.$disconnect()
    process.exit(1)
  })
