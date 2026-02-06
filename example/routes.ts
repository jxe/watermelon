// routes.ts — route definitions for the Slack-like messaging app.
// Each route maps a URL pattern to a datalog view (what data to fetch).
// Shape functions live in the page files alongside the components.

import { routes } from '../src'

export default routes({
  '/workspace/:workspaceId': {
    page: 'workspace.$workspaceId',
    view: `
      workspace(id: $workspaceId, name: ?workspaceName)
      channel(workspaceId: $workspaceId, id: ?channelId, name: ?channelName, topic: ?channelTopic)
      membership(workspaceId: $workspaceId, userId: ?memberId, role: ?memberRole)
      member: user(id: ?memberId, name: ?memberName, avatar: ?memberAvatar)
    `,
  },

  '/channel/:channelId': {
    page: 'channel.$channelId',
    view: `
      channel(id: $channelId, name: ?channelName, topic: ?channelTopic)
      message(channelId: $channelId, id: ?messageId, body: ?messageBody, authorId: ?messageAuthorId, createdAt: ?messageCreatedAt)
      author: user(id: ?messageAuthorId, name: ?authorName, avatar: ?authorAvatar)
    `,
  },

  '/user/:userId': {
    page: 'user.$userId',
    view: `
      user(id: $userId, name: ?userName, avatar: ?userAvatar, status: ?userStatus)
      membership(userId: $userId, workspaceId: ?memberWorkspaceId)
      workspace: workspace(id: ?memberWorkspaceId, name: ?workspaceName)
      channel(workspaceId: ?memberWorkspaceId, id: ?channelId, name: ?channelName)
    `,
  },

  '/channel/:channelId/message/:messageId': {
    page: 'channel.$channelId.message.$messageId',
    view: `
      channel(id: $channelId, name: ?channelName)
      message(id: $messageId, channelId: $channelId, body: ?messageBody, authorId: ?messageAuthorId, createdAt: ?messageCreatedAt)
      author: user(id: ?messageAuthorId, name: ?authorName, avatar: ?authorAvatar)
    `,
  },
})
