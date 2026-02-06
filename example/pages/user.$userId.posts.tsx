import React from 'react'
import { Frame } from '../../src/react/Frame'
import type { ShapeOf } from '../../src'
import type { Routes } from '../views'

type Props = ShapeOf<Routes, '/user/:userId/posts'>

export default function UserPosts({ user, posts }: Props) {
  return (
    <div>
      <h1>{user.name}&apos;s Posts</h1>
      <p>{user.email}</p>

      {posts.map((post) => (
        <article key={post.id} style={{ marginBottom: '2em' }}>
          <h2>{post.title}</h2>
          <p>{post.body}</p>
          <p>{post.commentCount} comments</p>

          {post.comments.map((comment) => (
            <div key={comment.id} style={{ marginLeft: '2em', borderLeft: '2px solid #ccc', paddingLeft: '1em' }}>
              <p>{comment.body}</p>
              <small>— {comment.author.name}</small>
            </div>
          ))}
        </article>
      ))}

      {/* Example of Frame embedding another route */}
      <hr />
      <h2>Community Events (embedded via Frame)</h2>
      <Frame src="/community/comm-1/events" fallback={<p>Loading events...</p>} />
    </div>
  )
}
