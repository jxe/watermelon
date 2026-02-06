import React from 'react'
import type { ShapeOf } from '../../src'
import type { Routes } from '../views'

type Props = ShapeOf<Routes, '/community/:communityId/events'>

export default function CommunityEvents({ communityName, upcoming, past }: Props) {
  return (
    <div>
      <h1>{communityName}</h1>

      <h2>Upcoming Events</h2>
      {upcoming.length === 0 && <p>No upcoming events.</p>}
      {upcoming.map((event) => (
        <div key={event.id} style={{ marginBottom: '1em' }}>
          <h3>{event.title}</h3>
          <p>
            {String(event.startTime)} — {event.rsvpCount} attending
            {event.rsvpOpen ? ' (RSVP open)' : ''}
          </p>
          <ul>
            {event.attendees.map((a, i) => (
              <li key={i}>{a.name}</li>
            ))}
          </ul>
        </div>
      ))}

      <h2>Past Events</h2>
      {past.length === 0 && <p>No past events.</p>}
      {past.map((event) => (
        <div key={event.id} style={{ marginBottom: '1em' }}>
          <h3>{event.title}</h3>
          <p>
            {String(event.startTime)} — {event.rsvpCount} attended
          </p>
        </div>
      ))}
    </div>
  )
}
