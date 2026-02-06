// views.ts — the single file that defines all routes, their data views,
// and their shape functions. This IS the routing file.

import { view, router, RouteConfig } from '../src'

// Shape return types — these flow through to page components via ShapeOf<>
interface EventItem {
  id: string
  title: string
  startTime: string
  rsvpOpen: boolean
  rsvpCount: number
  attendees: { name: string }[]
}

interface CommunityEventsShape {
  communityName: string
  upcoming: EventItem[]
  past: EventItem[]
}

interface CommentItem {
  id: string
  body: string
  author: { name: string; avatar: string | null }
}

interface PostItem {
  id: string
  title: string
  body: string
  commentCount: number
  comments: CommentItem[]
}

interface UserPostsShape {
  user: { name: string; email: string }
  posts: PostItem[]
}

// Define routes with `satisfies` to preserve literal types for ShapeOf<>
const routes = {

  '/community/:communityId/events': {
    view: view`
      community(id: $communityId, name: ?communityName)
      event(communityId: $communityId, id: ?eventId, title: ?eventTitle, startTime: ?startTime, rsvpOpen: ?rsvpOpen)
      rsvp(eventId: ?eventId, userId: ?rsvpUserId)
      rsvpUser: user(id: ?rsvpUserId, name: ?rsvpUserName)
    `,
    shape: (tuples: any): CommunityEventsShape => {
      const now = new Date()

      const events: EventItem[] = tuples.event.map((e: any) => {
        const rsvps = tuples.rsvp
          .filter((r: any) => r.eventId === e.eventId)
          .map((r: any) => {
            const u = tuples.rsvpUser.find((u: any) => u.rsvpUserId === r.rsvpUserId)
            return { name: u?.rsvpUserName ?? 'Unknown' }
          })

        return {
          id: e.eventId,
          title: e.eventTitle,
          startTime: e.startTime,
          rsvpOpen: e.rsvpOpen,
          rsvpCount: rsvps.length,
          attendees: rsvps,
        }
      })

      return {
        communityName: tuples.community[0]?.communityName ?? '',
        upcoming: events
          .filter(e => new Date(e.startTime) > now)
          .sort((a, b) => +new Date(a.startTime) - +new Date(b.startTime)),
        past: events
          .filter(e => new Date(e.startTime) <= now)
          .sort((a, b) => +new Date(b.startTime) - +new Date(a.startTime)),
      }
    },
  },

  '/user/:userId/posts': {
    view: view`
      user(id: $userId, name: ?userName, email: ?userEmail)
      post(authorId: $userId, id: ?postId, title: ?postTitle, body: ?postBody, published: true)
      comment(postId: ?postId, id: ?commentId, body: ?commentBody, authorId: ?commentAuthorId)
      commenter: user(id: ?commentAuthorId, name: ?commenterName, avatar: ?commenterAvatar)
    `,
    shape: (tuples: any): UserPostsShape => {
      const posts: PostItem[] = tuples.post.map((p: any) => {
        const comments: CommentItem[] = tuples.comment
          .filter((c: any) => c.postId === p.postId)
          .map((c: any) => {
            const author = tuples.commenter.find(
              (u: any) => u.commentAuthorId === c.commentAuthorId
            )
            return {
              id: c.commentId,
              body: c.commentBody,
              author: {
                name: author?.commenterName ?? 'Unknown',
                avatar: author?.commenterAvatar ?? null,
              },
            }
          })

        return {
          id: p.postId,
          title: p.postTitle,
          body: p.postBody,
          commentCount: comments.length,
          comments,
        }
      })

      return {
        user: {
          name: tuples.user[0]?.userName ?? '',
          email: tuples.user[0]?.userEmail ?? '',
        },
        posts,
      }
    },
  },

} satisfies Record<string, RouteConfig>

// Export the type for page components to use with ShapeOf<Routes, '/pattern'>
export type Routes = typeof routes

export default router(routes)
