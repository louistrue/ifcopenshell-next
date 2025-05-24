import Link from 'next/link'

export default function Home() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center p-24">
      <div className="z-10 w-full max-w-5xl items-center justify-between font-mono text-sm">
        <h1 className="text-4xl font-bold mb-8 text-center">IfcOpenShell WASM Demo</h1>
        <p className="text-center mb-8 text-gray-600">
          Test IfcOpenShell WebAssembly with Next.js
        </p>
        <div className="flex justify-center">
          <Link
            href="/ifc-viewer"
            className="bg-blue-500 hover:bg-blue-700 text-white font-bold py-3 px-6 rounded-lg transition-colors"
          >
            Open IFC Viewer Demo
          </Link>
        </div>
      </div>
    </main>
  )
}
