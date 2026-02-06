import React from 'react'
import { Frame } from '../../src/react/Frame'
import type { RouteAutoShapes } from '../generated/views.types'

// No shape function needed — auto-shape provides nested data directly.

type Props = RouteAutoShapes['/workspace/:workspaceId']

export default function Workspace({ workspace, channel, membership }: Props) {
  const defaultChannel = channel[0]

  return (
    <div style={{ display: 'flex', height: '100vh', fontFamily: 'sans-serif' }}>
      {/* Sidebar */}
      <nav style={{ width: 240, background: '#3f0e40', color: '#fff', padding: '1em', flexShrink: 0 }}>
        <h2 style={{ margin: '0 0 1em' }}>{workspace?.name ?? ''}</h2>

        <h3 style={{ fontSize: '0.8em', textTransform: 'uppercase', opacity: 0.7 }}>Channels</h3>
        <ul style={{ listStyle: 'none', padding: 0 }}>
          {channel.map(ch => (
            <li key={ch.id} style={{ padding: '4px 0' }}>
              <a href={`/channel/${ch.id}`} style={{ color: '#cdb4db', textDecoration: 'none' }}>
                # {ch.name}
              </a>
            </li>
          ))}
        </ul>

        <h3 style={{ fontSize: '0.8em', textTransform: 'uppercase', opacity: 0.7, marginTop: '1.5em' }}>
          Members ({membership.length})
        </h3>
        <ul style={{ listStyle: 'none', padding: 0 }}>
          {membership.map(m => (
            <li key={m.userId} style={{ padding: '4px 0', display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#2bac76', display: 'inline-block' }} />
              <a href={`/user/${m.userId}`} style={{ color: '#cdb4db', textDecoration: 'none' }}>
                {m.member?.name ?? 'Unknown'}
              </a>
              {m.role === 'admin' && <span style={{ fontSize: '0.7em', opacity: 0.6 }}>admin</span>}
            </li>
          ))}
        </ul>
      </nav>

      {/* Main content: embed the first channel as a Frame */}
      <main style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
        {defaultChannel ? (
          <Frame src={`/channel/${defaultChannel.id}`} fallback={<p style={{ padding: '1em' }}>Loading chat...</p>} />
        ) : (
          <p style={{ padding: '1em' }}>No channels yet.</p>
        )}
      </main>
    </div>
  )
}
