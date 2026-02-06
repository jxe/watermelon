import React from 'react'
import type { RouteViews } from '../generated/views.types'

export const shape = ({ user, membership, workspace, channel }: RouteViews['/user/:userId']) => {
  const channels = channel.map(c => {
    const ws = workspace.find(w => w.memberWorkspaceId === c.memberWorkspaceId)
    return {
      id: c.channelId,
      name: c.channelName,
      workspaceId: c.memberWorkspaceId,
      workspaceName: ws?.workspaceName ?? '',
    }
  })

  return {
    name: user[0]?.userName ?? '',
    avatar: user[0]?.userAvatar ?? null,
    status: user[0]?.userStatus ?? null,
    channels,
  }
}

type Props = ReturnType<typeof shape>

export default function UserProfile({ name, avatar, status, channels }: Props) {
  // Group channels by workspace
  const workspaces = new Map<string, { name: string; channels: typeof channels }>()
  for (const ch of channels) {
    if (!workspaces.has(ch.workspaceId)) {
      workspaces.set(ch.workspaceId, { name: ch.workspaceName, channels: [] })
    }
    workspaces.get(ch.workspaceId)!.channels.push(ch)
  }

  return (
    <div style={{ maxWidth: 480, margin: '2em auto', fontFamily: 'sans-serif' }}>
      {/* Profile header */}
      <div style={{ display: 'flex', gap: 16, alignItems: 'center', marginBottom: '1.5em' }}>
        <div style={{
          width: 72, height: 72, borderRadius: 8, background: '#e0e0e0',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: '2em', fontWeight: 'bold',
        }}>
          {avatar ? avatar.charAt(0).toUpperCase() : name.charAt(0)}
        </div>
        <div>
          <h1 style={{ margin: 0 }}>{name}</h1>
          {status && <p style={{ margin: '4px 0 0', color: '#666' }}>{status}</p>}
        </div>
      </div>

      {/* Channels grouped by workspace */}
      {Array.from(workspaces.entries()).map(([wsId, ws]) => (
        <div key={wsId} style={{ marginBottom: '1.5em' }}>
          <h3 style={{ color: '#666', fontSize: '0.9em' }}>
            <a href={`/workspace/${wsId}`} style={{ color: '#3f0e40', textDecoration: 'none' }}>
              {ws.name}
            </a>
          </h3>
          <ul style={{ listStyle: 'none', padding: 0 }}>
            {ws.channels.map(ch => (
              <li key={ch.id} style={{ padding: '4px 0' }}>
                <a href={`/channel/${ch.id}`} style={{ color: '#1264a3', textDecoration: 'none' }}>
                  # {ch.name}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}
