// Client entry point for the example app.
// Registers page module loaders and kicks off hydration.

import './styles.css'

// Register page modules so the hydration script can dynamically load them
window.__VIEWPOINT_PAGES__ = {
  '/workspace/:workspaceId': () => import('./pages/workspace.$workspaceId'),
  '/channel/:channelId': () => import('./pages/channel.$channelId'),
  '/user/:userId': () => import('./pages/user.$userId'),
  '/channel/:channelId/message/:messageId': () => import('./pages/channel.$channelId.message.$messageId'),
}

// Kick off hydration
import('../src/react/hydrate')
