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
  await prisma.comment.deleteMany()
  await prisma.rsvp.deleteMany()
  await prisma.post.deleteMany()
  await prisma.event.deleteMany()
  await prisma.community.deleteMany()
  await prisma.user.deleteMany()

  // Users
  const alice = await prisma.user.create({
    data: { id: 'user-1', name: 'Alice', email: 'alice@example.com', avatar: 'alice.png' },
  })
  const bob = await prisma.user.create({
    data: { id: 'user-2', name: 'Bob', email: 'bob@example.com', avatar: 'bob.png' },
  })
  const charlie = await prisma.user.create({
    data: { id: 'user-3', name: 'Charlie', email: 'charlie@example.com', avatar: null },
  })

  // Community
  const community = await prisma.community.create({
    data: { id: 'comm-1', name: 'AI Safety Berlin' },
  })

  // Events
  await prisma.event.create({
    data: { id: 'evt-1', communityId: 'comm-1', title: 'Alignment Workshop', startTime: new Date('2026-03-15'), rsvpOpen: true },
  })
  await prisma.event.create({
    data: { id: 'evt-2', communityId: 'comm-1', title: 'Past Meetup', startTime: new Date('2025-01-10'), rsvpOpen: false },
  })
  await prisma.event.create({
    data: { id: 'evt-3', communityId: 'comm-1', title: 'Reading Group', startTime: new Date('2026-04-01'), rsvpOpen: true },
  })

  // RSVPs
  await prisma.rsvp.create({ data: { id: 'rsvp-1', eventId: 'evt-1', userId: 'user-1' } })
  await prisma.rsvp.create({ data: { id: 'rsvp-2', eventId: 'evt-1', userId: 'user-2' } })
  await prisma.rsvp.create({ data: { id: 'rsvp-3', eventId: 'evt-2', userId: 'user-1' } })
  await prisma.rsvp.create({ data: { id: 'rsvp-4', eventId: 'evt-3', userId: 'user-3' } })

  // Posts
  await prisma.post.create({
    data: { id: 'post-1', authorId: 'user-1', title: 'On Alignment', body: 'Some thoughts...', published: true },
  })
  await prisma.post.create({
    data: { id: 'post-2', authorId: 'user-1', title: 'Draft Post', body: 'Not ready', published: false },
  })
  await prisma.post.create({
    data: { id: 'post-3', authorId: 'user-1', title: 'Value Theory', body: 'More thoughts...', published: true },
  })

  // Comments
  await prisma.comment.create({
    data: { id: 'cmt-1', postId: 'post-1', authorId: 'user-2', body: 'Great post!' },
  })
  await prisma.comment.create({
    data: { id: 'cmt-2', postId: 'post-1', authorId: 'user-3', body: 'Interesting take.' },
  })
  await prisma.comment.create({
    data: { id: 'cmt-3', postId: 'post-3', authorId: 'user-2', body: 'I agree.' },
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
