import React from 'react'
import { Frame } from '../../src/react/Frame'
import type { RouteViews } from '../generated/views.types'

export const shape = ({ workspace, channel, membership, member }: RouteViews['/workspace/:workspaceId']) => {
  const members = membership.map(m => {
    const u = member.find(u => u.memberId === m.memberId)
    return {
      userId: m.memberId,
      name: u?.memberName ?? 'Unknown',
      avatar: u?.memberAvatar ?? null,
      role: m.memberRole,
    }
  })

  return {
    workspaceName: workspace[0]?.workspaceName ?? '',
    channels: channel.map(c => ({
      id: c.channelId,
      name: c.channelName,
      topic: c.channelTopic ?? null,
    })),
    members,
  }
}

type Props = ReturnType<typeof shape>

export default function Workspace({ workspaceName, channels, members }: Props) {
  const defaultChannel = channels[0]

  return (
    <div style={{ display: 'flex', height: '100vh', fontFamily: 'sans-serif' }}>
      {/* Sidebar */}
      <nav style={{ width: 240, background: '#3f0e40', color: '#fff', padding: '1em', flexShrink: 0 }}>
        <h2 style={{ margin: '0 0 1em' }}>{workspaceName}</h2>

        <h3 style={{ fontSize: '0.8em', textTransform: 'uppercase', opacity: 0.7 }}>Channels</h3>
        <ul style={{ listStyle: 'none', padding: 0 }}>
          {channels.map(ch => (
            <li key={ch.id} style={{ padding: '4px 0' }}>
              <a href={`/channel/${ch.id}`} style={{ color: '#cdb4db', textDecoration: 'none' }}>
                # {ch.name}
              </a>
            </li>
          ))}
        </ul>

        <h3 style={{ fontSize: '0.8em', textTransform: 'uppercase', opacity: 0.7, marginTop: '1.5em' }}>
          Members ({members.length})
        </h3>
        <ul style={{ listStyle: 'none', padding: 0 }}>
          {members.map(m => (
            <li key={m.userId} style={{ padding: '4px 0', display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#2bac76', display: 'inline-block' }} />
              <a href={`/user/${m.userId}`} style={{ color: '#cdb4db', textDecoration: 'none' }}>
                {m.name}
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
