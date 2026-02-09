import { routes } from 'watermelon'

export default routes({
  '/': {
    page: 'index',
    data: `
      workspace(id, name)
    `,
  },

  '/register': {
    page: 'register',
    data: `
      workspace(id, name)
    `,
  },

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
    belongsInFrame: 'main',
    page: 'channel.$channelId',
    data: `
      channel(id: $channelId, name, topic)
      message(channelId: $channelId, id, body, authorId: ?authorId, createdAt)
      author: user(id: ?authorId, name, avatar)
    `,
  },

  '/workspace/:workspaceId/new-channel': {
    belongsInFrame: 'modal',
    page: 'workspace.$workspaceId.new-channel',
    data: `
      workspace(id: $workspaceId, name)
    `,
  },

  '/user/:userId': {
    belongsInFrame: 'modal',
    page: 'user.$userId',
    data: `
      user(id: $userId, name, avatar, status)
      membership(userId: $userId, workspaceId: ?workspaceId)
      workspace: workspace(id: ?workspaceId, name)
      channel(workspaceId: ?workspaceId, id, name)
    `,
  },

  '/channel/:channelId/message/:messageId': {
    belongsInFrame: 'detail',
    page: 'channel.$channelId.message.$messageId',
    data: `
      channel(id: $channelId, name)
      message(id: $messageId, channelId: $channelId, body, authorId: ?authorId, createdAt)
      author: user(id: ?authorId, name, avatar)
    `,
  },
})
