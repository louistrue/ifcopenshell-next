'use client'

import { useState, useEffect } from 'react'
import dynamic from 'next/dynamic'

// Dynamically import the IFC viewer component to avoid SSR issues
const IfcViewerComponent = dynamic(
    () => import('../../components/IfcViewerComponent'),
    {
        ssr: false,
        loading: () => <div>Loading IFC Viewer...</div>
    }
)

export default function IfcViewerPage() {
    const [mounted, setMounted] = useState(false)

    useEffect(() => {
        setMounted(true)
    }, [])

    if (!mounted) {
        return null
    }

    return (
        <div className="min-h-screen p-4">
            <h1 className="text-3xl font-bold mb-6 text-center">IFC Viewer with IfcOpenShell WASM</h1>
            <IfcViewerComponent />
        </div>
    )
} 