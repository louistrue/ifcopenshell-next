> **Archived.** This repo is no longer maintained. Its functionality now lives in [ifc-lite](https://github.com/LTplus-AG/ifc-lite): client-side IFC parsing and geometry run in the browser with `@ifc-lite/parser` and `@ifc-lite/geometry`.

# IfcOpenShell WASM + Next.js Implementation Guide

A complete implementation guide and working demo for integrating **IfcOpenShell WebAssembly** with **Next.js** applications. This repository demonstrates how to build web-based IFC file processing capabilities without server dependencies.

## 🎯 What This Repo Demonstrates

This is a **reference implementation** showing how to:
- Load and configure IfcOpenShell WASM in a Next.js environment
- Handle IFC file processing entirely client-side
- Extract comprehensive building element data (properties, quantities, materials)
- Implement pagination for large IFC models
- Deploy to Vercel with proper CORS configuration

## 🚀 Quick Start

```bash
git clone <your-repo>
cd ifcopenshell-next
npm install
npm run dev
```

Visit `http://localhost:3000` and upload an IFC file to see it in action.

## 📋 Implementation Guide

### Step 1: Project Setup

Create a new Next.js project with TypeScript and Tailwind:

```bash
npx create-next-app@latest your-project --typescript --tailwind --eslint --app --src-dir
cd your-project
```

### Step 2: Component Architecture

Create the core structure for WASM integration:

```typescript
// src/components/IfcProcessor.tsx
'use client'

import { useState, useEffect, useRef } from 'react'

declare global {
  interface Window {
    loadPyodide: any
    pyodide: any
  }
}

export default function IfcProcessor() {
  const [pyodideReady, setPyodideReady] = useState(false)
  const [status, setStatus] = useState('Initializing...')
  const pyodideRef = useRef<any>(null)

  // ... implementation
}
```

### Step 3: Pyodide and IfcOpenShell Loading

The key to successful integration is proper initialization:

```typescript
useEffect(() => {
  const loadPyodideAndIfcOpenShell = async () => {
    try {
             // 1. Load Pyodide script dynamically (v0.26.2 for Emscripten 3.1.58 compatibility)
       const script = document.createElement('script')
       script.src = 'https://cdn.jsdelivr.net/pyodide/v0.26.2/full/pyodide.js'
       script.async = true
       
       await new Promise((resolve, reject) => {
         script.onload = resolve
         script.onerror = reject
         document.head.appendChild(script)
       })

       // 2. Initialize Pyodide
       const pyodide = await window.loadPyodide({
         indexURL: 'https://cdn.jsdelivr.net/pyodide/v0.26.2/full/'
       })
      
      pyodideRef.current = pyodide

      // 3. Install dependencies
      await pyodide.loadPackage(['micropip', 'numpy'])
      const micropip = pyodide.pyimport('micropip')
      
             // 4. Install IfcOpenShell WASM v0.8.2
       // CRITICAL: Use jsDelivr CDN for CORS compatibility  
       await micropip.install('https://cdn.jsdelivr.net/gh/IfcOpenShell/wasm-wheels@main/ifcopenshell-0.8.2+d50e806-cp312-cp312-emscripten_3_1_58_wasm32.whl')
      
      setPyodideReady(true)
    } catch (error) {
      console.error('Failed to load IfcOpenShell:', error)
      setStatus(`Error: ${error.message}`)
    }
  }

  loadPyodideAndIfcOpenShell()
}, [])
```

### Step 4: File Processing Implementation

Handle IFC files using the virtual file system approach:

```typescript
const processIfcFile = async (fileData: Uint8Array) => {
  const pythonCode = `
import ifcopenshell
import json

# CRITICAL: Write to virtual file system first
# IfcOpenShell.open() requires a file path, not BytesIO
temp_file_path = "/tmp/temp_ifc_file.ifc"
with open(temp_file_path, "wb") as temp_file:
    temp_file.write(bytes(ifc_data.to_py()))

# Open and process IFC file
ifc_file = ifcopenshell.open(temp_file_path)
building_elements = ifc_file.by_type("IfcBuildingElement")

# Extract data (see full implementation below)
elements = []
for element in building_elements:
    element_data = {
        'id': element.GlobalId,
        'ifc_class': element.is_a(),
        'object_type': get_object_type(element),
        # ... more extraction logic
    }
    elements.append(element_data)

# Cleanup and return
import os
try:
    os.remove(temp_file_path)
except:
    pass

json.dumps({'elements': elements})
`

  pyodideRef.current.globals.set('ifc_data', fileData)
  const result = await pyodideRef.current.runPythonAsync(pythonCode)
  return JSON.parse(result)
}
```

### Step 5: Dynamic Imports (SSR Prevention)

Prevent server-side rendering issues:

```typescript
// src/app/ifc-viewer/page.tsx
'use client'

import dynamic from 'next/dynamic'

const IfcProcessor = dynamic(
  () => import('../../components/IfcProcessor'),
  { 
    ssr: false,  // CRITICAL: Disable SSR for WASM components
    loading: () => <div>Loading IFC Processor...</div>
  }
)

export default function IfcViewerPage() {
  return <IfcProcessor />
}
```

## 🔧 Key Implementation Details

### CORS Configuration

**Problem**: GitHub raw URLs don't have CORS headers
**Solution**: Use jsDelivr CDN to serve GitHub files with CORS headers

```typescript
// ❌ This will fail with CORS errors
await micropip.install('https://github.com/IfcOpenShell/wasm-wheels/raw/main/ifcopenshell-0.8.2+d50e806-cp312-cp312-emscripten_3_1_58_wasm32.whl')

// ✅ This works with proper CORS headers via jsDelivr CDN
await micropip.install('https://cdn.jsdelivr.net/gh/IfcOpenShell/wasm-wheels@main/ifcopenshell-0.8.2+d50e806-cp312-cp312-emscripten_3_1_58_wasm32.whl')
```

### Emscripten Version Compatibility

**Critical**: IfcOpenShell WASM wheels must match Pyodide's Emscripten version:

```typescript
// ❌ This will fail with version mismatch
// IfcOpenShell v0.8.2 (Emscripten 3.1.58) + Pyodide v0.24.1 (Emscripten 3.1.45)
// Error: Wheel was built with Emscripten v3.1.58 but Pyodide was built with Emscripten v3.1.45

// ✅ Use compatible versions  
// IfcOpenShell v0.8.2 (Emscripten 3.1.58) + Pyodide v0.26.2 (Emscripten 3.1.58)
const pyodide = await window.loadPyodide({
  indexURL: 'https://cdn.jsdelivr.net/pyodide/v0.26.2/full/'
})
await micropip.install('https://cdn.jsdelivr.net/gh/IfcOpenShell/wasm-wheels@main/ifcopenshell-0.8.2+d50e806-cp312-cp312-emscripten_3_1_58_wasm32.whl')
```

### File System Handling

**Problem**: `ifcopenshell.open()` expects file paths, not BytesIO objects
**Solution**: Write to Pyodide's virtual file system first

```python
# ❌ This doesn't work
from io import BytesIO
file_stream = BytesIO(ifc_bytes)
ifc_file = ifcopenshell.open(file_stream)  # TypeError

# ✅ This works
temp_file_path = "/tmp/temp_ifc_file.ifc"
with open(temp_file_path, "wb") as temp_file:
    temp_file.write(ifc_bytes)
ifc_file = ifcopenshell.open(temp_file_path)
```

### Performance Optimization

```typescript
// Store file data for pagination without re-reading
const handleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
  const file = event.target.files?.[0]
  const arrayBuffer = await file.arrayBuffer()
  const uint8Array = new Uint8Array(arrayBuffer)
  
  // Store in ref for reuse during pagination
  pyodideRef.current.fileData = uint8Array
  await processIfcFile(uint8Array)
}

// Reprocess on page change without re-uploading
useEffect(() => {
  if (pyodideRef.current?.fileData) {
    processIfcFile(pyodideRef.current.fileData)
  }
}, [currentPage])
```

## 🛠️ Development Tips

### Debug Mode
```typescript
// Enable detailed logging
const DEBUG = process.env.NODE_ENV === 'development'

if (DEBUG) {
  pyodideRef.current.runPython(`
    import logging
    logging.basicConfig(level=logging.DEBUG)
  `)
}
```

### Error Boundaries
```typescript
// Wrap WASM components in error boundaries
import { ErrorBoundary } from 'react-error-boundary'

function ErrorFallback({error}) {
  return (
    <div role="alert">
      <h2>IfcOpenShell WASM Error:</h2>
      <pre>{error.message}</pre>
    </div>
  )
}

export default function App() {
  return (
    <ErrorBoundary FallbackComponent={ErrorFallback}>
      <IfcProcessor />
    </ErrorBoundary>
  )
}
```

### Progressive Loading
```typescript
// Show progress during WASM initialization
const [loadingProgress, setLoadingProgress] = useState(0)

const loadWithProgress = async () => {
  setLoadingProgress(10) // Started
  const script = await loadScript()
  setLoadingProgress(30) // Script loaded
  const pyodide = await initPyodide()
  setLoadingProgress(60) // Pyodide ready
  await installPackages()
  setLoadingProgress(100) // Complete
}
```

## 📚 Resources

- **IfcOpenShell Docs**: [ifcopenshell.org](https://ifcopenshell.org/)
- **IfcOpenShell WASM Wheels**: [wasm-wheels repository](https://github.com/IfcOpenShell/wasm-wheels)
- **Pyodide Docs**: [pyodide.org](https://pyodide.org/)
- **IFC Specification**: [buildingSMART Standards](https://www.buildingsmart.org/standards/bsi-standards/industry-foundation-classes/)
- **Legacy WASM Demo**: [IfcOpenShell WASM Preview](https://ifcopenshell.github.io/wasm-preview/)
