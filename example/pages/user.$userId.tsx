import React from 'react'
import type { RouteAutoShapes } from '../generated/views.types'

// No shape function needed — auto-shape provides nested data directly.

type Props = RouteAutoShapes['/user/:userId']

export default function UserProfile({ user, membership }: Props) {
  return (
    <div style={{ maxWidth: 480, margin: '2em auto', fontFamily: 'sans-serif' }}>
      {/* Profile header */}
      <div style={{ display: 'flex', gap: 16, alignItems: 'center', marginBottom: '1.5em' }}>
        <div style={{
          width: 72, height: 72, borderRadius: 8, background: '#e0e0e0',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: '2em', fontWeight: 'bold',
        }}>
          {user?.avatar ? user.avatar.charAt(0).toUpperCase() : (user?.name ?? '?').charAt(0)}
        </div>
        <div>
          <h1 style={{ margin: 0 }}>{user?.name ?? ''}</h1>
          {user?.status && <p style={{ margin: '4px 0 0', color: '#666' }}>{user.status}</p>}
        </div>
      </div>

      {/* Channels grouped by workspace (via membership) */}
      {membership.map(m => (
        <div key={m.workspaceId} style={{ marginBottom: '1.5em' }}>
          <h3 style={{ color: '#666', fontSize: '0.9em' }}>
            <a href={`/workspace/${m.workspaceId}`} style={{ color: '#3f0e40', textDecoration: 'none' }}>
              {m.workspace?.name ?? ''}
            </a>
          </h3>
          <ul style={{ listStyle: 'none', padding: 0 }}>
            {(m.channel ?? []).map(ch => (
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
