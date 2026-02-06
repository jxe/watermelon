import React from 'react'
import { Frame } from '../../src/react/Frame'
import type { RouteAutoShapes } from '../generated/views.types'

// No shape function needed — auto-shape provides nested data directly.

type Props = RouteAutoShapes['/channel/:channelId/message/:messageId']

export default function MessageDetail({ channel, message }: Props) {
  const authorName = message?.author?.name ?? 'Unknown'
  const authorAvatar = message?.author?.avatar ?? null

  return (
    <div style={{
      maxWidth: 600, margin: '2em auto', fontFamily: 'sans-serif',
      border: '1px solid #e0e0e0', borderRadius: 8, overflow: 'hidden',
    }}>
      {/* Modal header */}
      <header style={{ padding: '12px 20px', background: '#f8f8f8', borderBottom: '1px solid #e0e0e0' }}>
        <h2 style={{ margin: 0, fontSize: '1em' }}>Message in #{channel?.name ?? ''}</h2>
      </header>

      {/* Message content */}
      <div style={{ padding: 20 }}>
        <div style={{ display: 'flex', gap: 12, marginBottom: '1em' }}>
          <div style={{
            width: 40, height: 40, borderRadius: 4, background: '#e0e0e0',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: '1em', fontWeight: 'bold', flexShrink: 0,
          }}>
            {authorAvatar ? authorAvatar.charAt(0).toUpperCase() : authorName.charAt(0)}
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
              <strong>{authorName}</strong>
              <time style={{ fontSize: '0.75em', color: '#999' }}>{String(message?.createdAt ?? '')}</time>
            </div>
            <p style={{ margin: '8px 0 0', fontSize: '1.1em' }}>{message?.body ?? ''}</p>
          </div>
        </div>
      </div>

      {/* Author profile embedded as a Frame */}
      <div style={{ borderTop: '1px solid #e0e0e0', padding: 20, background: '#fafafa' }}>
        <h3 style={{ margin: '0 0 12px', fontSize: '0.85em', color: '#666', textTransform: 'uppercase' }}>
          About the author
        </h3>
        <Frame src={`/user/${message?.authorId ?? ''}`} fallback={<p>Loading profile...</p>} />
      </div>
    </div>
  )
}
