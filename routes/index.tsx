import type { RouteProps } from '../generated/watermelon.types'

export default function Home({ workspace }: RouteProps['/']) {
  return (
    <div className="min-h-screen bg-[#3f0e40] flex items-center justify-center">
      <div className="bg-white rounded-lg shadow-xl p-10 max-w-md w-full text-center">
        <h1 className="text-3xl font-bold mb-2">Welcome to Watermelon</h1>
        <p className="text-gray-500 mb-8">A real-time workspace for your team.</p>

        <a
          href="/register"
          className="block w-full bg-[#3f0e40] text-white py-3 px-6 rounded font-semibold no-underline mb-4 hover:bg-[#5b2160]"
        >
          Create an account
        </a>

        {workspace.length > 0 && (
          <div className="mt-6 pt-6 border-t border-gray-200">
            <p className="text-sm text-gray-500 mb-3">Or jump into a workspace:</p>
            <ul className="list-none p-0 space-y-2">
              {workspace.map(ws => (
                <li key={ws.id}>
                  <a
                    href={`/workspace/${ws.id}`}
                    className="text-[#1264a3] no-underline font-medium"
                  >
                    {ws.name}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  )
}
