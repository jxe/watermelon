// views.ts — all routes for the Slack-like messaging app.
// Each route defines a datalog view (what data to fetch) and a shape function
// (how to transform flat tuples into the nested structure the UI needs).

import { view, router, RouteConfig } from '../src'

// ── Shape types ─────────────────────────────────────────────────

interface ChannelListItem {
  id: string
  name: string
  topic: string | null
}

interface MemberItem {
  userId: string
  name: string
  avatar: string | null
  role: string
}

interface WorkspaceShape {
  workspaceName: string
  channels: ChannelListItem[]
  members: MemberItem[]
}

interface MessageItem {
  id: string
  body: string
  createdAt: Date
  authorId: string
  authorName: string
  authorAvatar: string | null
}

interface ChannelShape {
  channelName: string
  topic: string | null
  messages: MessageItem[]
}

interface UserChannelItem {
  id: string
  name: string
  workspaceId: string
  workspaceName: string
}

interface UserShape {
  name: string
  avatar: string | null
  status: string | null
  channels: UserChannelItem[]
}

interface MessageDetailShape {
  channelName: string
  body: string
  createdAt: Date
  authorName: string
  authorAvatar: string | null
  authorId: string
}

// ── Routes ──────────────────────────────────────────────────────

const routes = {

  // Workspace: sidebar with channels + member list
  '/workspace/:workspaceId': {
    view: view`
      workspace(id: $workspaceId, name: ?workspaceName)
      channel(workspaceId: $workspaceId, id: ?channelId, name: ?channelName, topic: ?channelTopic)
      membership(workspaceId: $workspaceId, userId: ?memberId, role: ?memberRole)
      member: user(id: ?memberId, name: ?memberName, avatar: ?memberAvatar)
    `,
    shape: (tuples: any): WorkspaceShape => {
      const members: MemberItem[] = tuples.membership.map((m: any) => {
        const u = tuples.member.find((u: any) => u.memberId === m.memberId)
        return {
          userId: m.memberId,
          name: u?.memberName ?? 'Unknown',
          avatar: u?.memberAvatar ?? null,
          role: m.memberRole,
        }
      })

      return {
        workspaceName: tuples.workspace[0]?.workspaceName ?? '',
        channels: tuples.channel.map((c: any) => ({
          id: c.channelId,
          name: c.channelName,
          topic: c.channelTopic ?? null,
        })),
        members,
      }
    },
  },

  // Channel chat: message list with authors
  '/channel/:channelId': {
    view: view`
      channel(id: $channelId, name: ?channelName, topic: ?channelTopic)
      message(channelId: $channelId, id: ?messageId, body: ?messageBody, authorId: ?messageAuthorId, createdAt: ?messageCreatedAt)
      author: user(id: ?messageAuthorId, name: ?authorName, avatar: ?authorAvatar)
    `,
    shape: (tuples: any): ChannelShape => {
      const messages: MessageItem[] = tuples.message
        .map((m: any) => {
          const author = tuples.author.find((a: any) => a.messageAuthorId === m.messageAuthorId)
          return {
            id: m.messageId,
            body: m.messageBody,
            createdAt: m.messageCreatedAt,
            authorId: m.messageAuthorId,
            authorName: author?.authorName ?? 'Unknown',
            authorAvatar: author?.authorAvatar ?? null,
          }
        })
        .sort((a: MessageItem, b: MessageItem) => +new Date(a.createdAt) - +new Date(b.createdAt))

      return {
        channelName: tuples.channel[0]?.channelName ?? '',
        topic: tuples.channel[0]?.channelTopic ?? null,
        messages,
      }
    },
  },

  // User profile: info + channels they're in
  '/user/:userId': {
    view: view`
      user(id: $userId, name: ?userName, avatar: ?userAvatar, status: ?userStatus)
      membership(userId: $userId, workspaceId: ?memberWorkspaceId)
      workspace: workspace(id: ?memberWorkspaceId, name: ?workspaceName)
      channel(workspaceId: ?memberWorkspaceId, id: ?channelId, name: ?channelName)
    `,
    shape: (tuples: any): UserShape => {
      const channels: UserChannelItem[] = tuples.channel.map((c: any) => {
        const ws = tuples.workspace.find((w: any) => w.memberWorkspaceId === c.memberWorkspaceId)
        return {
          id: c.channelId,
          name: c.channelName,
          workspaceId: c.memberWorkspaceId,
          workspaceName: ws?.workspaceName ?? '',
        }
      })

      return {
        name: tuples.user[0]?.userName ?? '',
        avatar: tuples.user[0]?.userAvatar ?? null,
        status: tuples.user[0]?.userStatus ?? null,
        channels,
      }
    },
  },

  // Single message detail (for modal overlay)
  '/channel/:channelId/message/:messageId': {
    view: view`
      channel(id: $channelId, name: ?channelName)
      message(id: $messageId, channelId: $channelId, body: ?messageBody, authorId: ?messageAuthorId, createdAt: ?messageCreatedAt)
      author: user(id: ?messageAuthorId, name: ?authorName, avatar: ?authorAvatar)
    `,
    shape: (tuples: any): MessageDetailShape => {
      const msg = tuples.message[0]
      const author = tuples.author[0]
      return {
        channelName: tuples.channel[0]?.channelName ?? '',
        body: msg?.messageBody ?? '',
        createdAt: msg?.messageCreatedAt ?? new Date(),
        authorName: author?.authorName ?? 'Unknown',
        authorAvatar: author?.authorAvatar ?? null,
        authorId: msg?.messageAuthorId ?? '',
      }
    },
  },

} satisfies Record<string, RouteConfig>

export type Routes = typeof routes
export default router(routes)
