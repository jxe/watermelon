import { routes } from '../runtime/index'

export default routes({
  '/workspace/:workspaceId': {
    page: 'workspace.$workspaceId',
    data: `
      workspace(id: $workspaceId, name)
      channel(workspaceId: $workspaceId, id, name, topic)
      membership(workspaceId: $workspaceId, userId: ?memberId, role)
      member: user(id: ?memberId, name, avatar)
    `,
  },

  '/channel/:channelId': {
    frameOnly: true,
    page: 'channel.$channelId',
    data: `
      channel(id: $channelId, name, topic)
      message(channelId: $channelId, id, body, authorId: ?authorId, createdAt)
      author: user(id: ?authorId, name, avatar)
    `,
  },

  '/user/:userId': {
    frameOnly: true,
    page: 'user.$userId',
    data: `
      user(id: $userId, name, avatar, status)
      membership(userId: $userId, workspaceId: ?workspaceId)
      workspace: workspace(id: ?workspaceId, name)
      channel(workspaceId: ?workspaceId, id, name)
    `,
  },

  '/channel/:channelId/message/:messageId': {
    frameOnly: true,
    page: 'channel.$channelId.message.$messageId',
    data: `
      channel(id: $channelId, name)
      message(id: $messageId, channelId: $channelId, body, authorId: ?authorId, createdAt)
      author: user(id: ?authorId, name, avatar)
    `,
  },
})
