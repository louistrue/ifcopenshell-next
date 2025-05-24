'use client'

import React, { useState, useEffect, useRef } from 'react'

// Pyodide type definitions
interface PyodideInterface {
    loadPackage: (packages: string[]) => Promise<void>
    pyimport: (name: string) => PyodideModule
    globals: {
        set: (name: string, value: unknown) => void
    }
    runPythonAsync: (code: string) => Promise<string>
    fileData?: Uint8Array
}

interface PyodideModule {
    install: (url: string) => Promise<void>
}

declare global {
    interface Window {
        loadPyodide: (config: { indexURL: string }) => Promise<PyodideInterface>
        pyodide: PyodideInterface | null
    }
}

interface IfcElement {
    id: string
    ifc_class: string
    object_type: string
    properties?: Record<string, string | number | boolean>
    quantities?: {
        volume?: { net?: number; gross?: number }
        area?: { net?: number; gross?: number }
        dimensions?: { length?: number; width?: number; height?: number }
    }
    materials?: string[]
    material_volumes?: Record<string, {
        fraction: number
        volume: number
        width?: number
    }>
}

interface IfcResponse {
    metadata: {
        total_elements: number
        total_pages: number
        current_page: number
        page_size: number
        units: {
            length: string
            area: string
            volume: string
        }
    }
    model_info?: {
        file_name: string
        schema: string
    }
    elements: IfcElement[]
}

export default function IfcViewerComponent() {
    const [loading, setLoading] = useState(true)
    const [status, setStatus] = useState('Initializing...')
    const [pyodideReady, setPyodideReady] = useState(false)
    const [response, setResponse] = useState<IfcResponse | null>(null)
    const [selectedFile, setSelectedFile] = useState<File | null>(null)
    const [currentPage, setCurrentPage] = useState(1)
    const [pageSize] = useState(50)
    const fileInputRef = useRef<HTMLInputElement>(null)
    const pyodideRef = useRef<PyodideInterface | null>(null)

    // Load Pyodide and IfcOpenShell
    useEffect(() => {
        const loadPyodideAndIfcOpenShell = async () => {
            try {
                setStatus('Loading Pyodide...')

                // Load Pyodide script - using v0.26.2 for Emscripten 3.1.58 compatibility
                const script = document.createElement('script')
                script.src = 'https://cdn.jsdelivr.net/pyodide/v0.26.2/full/pyodide.js'
                script.async = true

                await new Promise((resolve, reject) => {
                    script.onload = resolve
                    script.onerror = reject
                    document.head.appendChild(script)
                })

                setStatus('Initializing Pyodide...')
                const pyodide = await window.loadPyodide({
                    indexURL: 'https://cdn.jsdelivr.net/pyodide/v0.26.2/full/'
                })

                pyodideRef.current = pyodide
                window.pyodide = pyodide

                setStatus('Loading micropip...')
                await pyodide.loadPackage(['micropip', 'numpy'])

                const micropip = pyodide.pyimport('micropip')

                setStatus('Loading IfcOpenShell WASM (this may take a moment)...')
                // Use the latest IfcOpenShell WASM v0.8.2 from wasm-wheels repository via jsDelivr CDN
                await micropip.install('https://cdn.jsdelivr.net/gh/IfcOpenShell/wasm-wheels@main/ifcopenshell-0.8.2+d50e806-cp312-cp312-emscripten_3_1_58_wasm32.whl')

                setStatus('IfcOpenShell ready!')
                setPyodideReady(true)
                setLoading(false)
            } catch (error) {
                console.error('Error loading Pyodide/IfcOpenShell:', error)
                setStatus(`Error: ${error instanceof Error ? error.message : String(error)}`)
                setLoading(false)
            }
        }

        loadPyodideAndIfcOpenShell()

        return () => {
            // Cleanup
            if (window.pyodide) {
                window.pyodide = null
            }
        }
    }, [])

    const processIfc = React.useCallback(async (fileData: Uint8Array) => {
        if (!pyodideReady || !pyodideRef.current) return

        try {
            // Pass the file data to Python
            pyodideRef.current.globals.set('ifc_data', fileData)

            setStatus('Parsing IFC file...')

            // Python code to parse IFC file with comprehensive analysis
            const pythonCode = `
import ifcopenshell
import json
import math

# Helper functions
def round_value(value, digits=2):
    if value is None:
        return None
    try:
        return round(float(value), digits)
    except:
        return value

def get_object_type(element):
    """Get the object type name from element."""
    try:
        if hasattr(element, 'ObjectType') and element.ObjectType:
            return element.ObjectType
        
        # Try to get from type definition
        if hasattr(element, 'IsTypedBy') and element.IsTypedBy:
            for rel in element.IsTypedBy:
                if hasattr(rel, 'RelatingType') and rel.RelatingType:
                    if hasattr(rel.RelatingType, 'Name') and rel.RelatingType.Name:
                        return rel.RelatingType.Name
        
        # Try Name property
        if hasattr(element, 'Name') and element.Name:
            return element.Name
            
        return element.is_a()
    except:
        return element.is_a()

def get_common_properties(element):
    """Extract common properties from element."""
    properties = {}
    
    try:
        # Basic properties
        if hasattr(element, 'Name') and element.Name:
            properties['name'] = element.Name
        if hasattr(element, 'Description') and element.Description:
            properties['description'] = element.Description
        if hasattr(element, 'ObjectType') and element.ObjectType:
            properties['objectType'] = element.ObjectType
        if hasattr(element, 'Tag') and element.Tag:
            properties['tag'] = element.Tag
            
        # Property sets
        if hasattr(element, 'IsDefinedBy'):
            for rel in element.IsDefinedBy:
                if rel.is_a('IfcRelDefinesByProperties'):
                    prop_def = rel.RelatingPropertyDefinition
                    if prop_def.is_a('IfcPropertySet'):
                        for prop in prop_def.HasProperties:
                            if prop.is_a('IfcPropertySingleValue'):
                                if prop.NominalValue:
                                    properties[prop.Name] = str(prop.NominalValue.wrappedValue)
    except:
        pass
        
    return properties

def get_quantities(element):
    """Extract quantities from element."""
    quantities = {}
    
    try:
        if hasattr(element, 'IsDefinedBy'):
            for rel in element.IsDefinedBy:
                if rel.is_a('IfcRelDefinesByProperties'):
                    prop_def = rel.RelatingPropertyDefinition
                    if prop_def.is_a('IfcElementQuantity'):
                        for qty in prop_def.Quantities:
                            if qty.is_a('IfcQuantityVolume'):
                                if 'volume' not in quantities:
                                    quantities['volume'] = {}
                                if 'net' in qty.Name.lower():
                                    quantities['volume']['net'] = round_value(qty.VolumeValue, 5)
                                elif 'gross' in qty.Name.lower():
                                    quantities['volume']['gross'] = round_value(qty.VolumeValue, 5)
                                else:
                                    quantities['volume']['value'] = round_value(qty.VolumeValue, 5)
                            elif qty.is_a('IfcQuantityArea'):
                                if 'area' not in quantities:
                                    quantities['area'] = {}
                                if 'net' in qty.Name.lower():
                                    quantities['area']['net'] = round_value(qty.AreaValue, 5)
                                elif 'gross' in qty.Name.lower():
                                    quantities['area']['gross'] = round_value(qty.AreaValue, 5)
                                else:
                                    quantities['area']['value'] = round_value(qty.AreaValue, 5)
                            elif qty.is_a('IfcQuantityLength'):
                                if 'dimensions' not in quantities:
                                    quantities['dimensions'] = {}
                                name_lower = qty.Name.lower()
                                if 'length' in name_lower:
                                    quantities['dimensions']['length'] = round_value(qty.LengthValue)
                                elif 'width' in name_lower:
                                    quantities['dimensions']['width'] = round_value(qty.LengthValue)
                                elif 'height' in name_lower:
                                    quantities['dimensions']['height'] = round_value(qty.LengthValue)
    except:
        pass
        
    return quantities

def get_materials(element):
    """Extract material names from element."""
    materials = []
    
    try:
        if hasattr(element, 'HasAssociations'):
            for rel in element.HasAssociations:
                if rel.is_a('IfcRelAssociatesMaterial'):
                    material = rel.RelatingMaterial
                    if material.is_a('IfcMaterial'):
                        if material.Name:
                            materials.append(material.Name)
                    elif material.is_a('IfcMaterialLayerSet'):
                        for layer in material.MaterialLayers:
                            if layer.Material and layer.Material.Name:
                                materials.append(layer.Material.Name)
                    elif material.is_a('IfcMaterialConstituentSet'):
                        for constituent in material.MaterialConstituents:
                            if constituent.Material and constituent.Material.Name:
                                materials.append(constituent.Material.Name)
    except:
        pass
        
    return list(set(materials))  # Remove duplicates

# Convert the uint8 array to bytes
ifc_bytes = bytes(ifc_data.to_py())

# Write bytes to a temporary file in the virtual file system
temp_file_path = "/tmp/temp_ifc_file.ifc"
with open(temp_file_path, "wb") as temp_file:
    temp_file.write(ifc_bytes)

# Open the IFC file using the temporary file path
ifc_file = ifcopenshell.open(temp_file_path)

# Get building elements only (more relevant than all entities)
building_elements = ifc_file.by_type("IfcBuildingElement")

# Calculate pagination
total_elements = len(building_elements)
page_size = ${pageSize}
current_page = ${currentPage}
total_pages = math.ceil(total_elements / page_size) if total_elements > 0 else 1

# Get page slice
start_idx = (current_page - 1) * page_size
end_idx = min(start_idx + page_size, total_elements)
page_elements = building_elements[start_idx:end_idx]

# Process elements
elements = []
for element in page_elements:
    element_info = {
        'id': element.GlobalId,
        'ifc_class': element.is_a(),
        'object_type': get_object_type(element),
        'properties': get_common_properties(element),
        'quantities': get_quantities(element),
        'materials': get_materials(element)
    }
    elements.append(element_info)

# Prepare response
response = {
    'metadata': {
        'total_elements': total_elements,
        'total_pages': total_pages,
        'current_page': current_page,
        'page_size': page_size,
        'units': {
            'length': 'METRE',
            'area': 'METRE²',
            'volume': 'METRE³'
        }
    },
    'model_info': {
        'file_name': 'uploaded_file.ifc',
        'schema': ifc_file.schema
    },
    'elements': elements
}

# Convert to JSON
result = json.dumps(response)

# Clean up temporary file
try:
    os.remove(temp_file_path)
except:
    pass

result
`

            const result = await pyodideRef.current.runPythonAsync(pythonCode)
            const parsedResponse = JSON.parse(result)

            setResponse(parsedResponse)
            setStatus(`Successfully loaded ${parsedResponse.metadata.total_elements} IFC elements (Page ${parsedResponse.metadata.current_page} of ${parsedResponse.metadata.total_pages})`)
        } catch (error) {
            console.error('Error processing IFC file:', error)
            setStatus(`Error processing file: ${error instanceof Error ? error.message : String(error)}`)
        }
    }, [pyodideReady, currentPage, pageSize])

    const handleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0]
        if (!file || !pyodideReady) return

        setSelectedFile(file)
        setCurrentPage(1) // Reset to first page
        setStatus('Reading IFC file...')

        try {
            const arrayBuffer = await file.arrayBuffer()
            const uint8Array = new Uint8Array(arrayBuffer)

            // Store file data for pagination
            if (pyodideRef.current) {
                pyodideRef.current.fileData = uint8Array
            }

            await processIfc(uint8Array)
        } catch (error) {
            console.error('Error reading file:', error)
            setStatus(`Error reading file: ${error instanceof Error ? error.message : String(error)}`)
        }
    }

    // Effect to handle page changes
    useEffect(() => {
        const pyodideInstance = pyodideRef.current
        if (selectedFile && pyodideReady && pyodideInstance?.fileData) {
            processIfc(pyodideInstance.fileData)
        }
    }, [currentPage, pageSize, pyodideReady, selectedFile, processIfc])

    return (
        <div className="max-w-7xl mx-auto">
            <div className="bg-white shadow-md rounded-lg p-6 mb-6">
                <h2 className="text-xl font-semibold mb-4">Status</h2>
                <p className={`text-sm ${loading ? 'text-yellow-600' : 'text-green-600'}`}>
                    {status}
                </p>
            </div>

            <div className="bg-white shadow-md rounded-lg p-6 mb-6">
                <h2 className="text-xl font-semibold mb-4">Upload IFC File</h2>
                <input
                    ref={fileInputRef}
                    type="file"
                    accept=".ifc"
                    onChange={handleFileUpload}
                    disabled={!pyodideReady}
                    className="block w-full text-sm text-gray-500
            file:mr-4 file:py-2 file:px-4
            file:rounded-full file:border-0
            file:text-sm file:font-semibold
            file:bg-blue-50 file:text-blue-700
            hover:file:bg-blue-100
            disabled:opacity-50 disabled:cursor-not-allowed"
                />
                {selectedFile && (
                    <p className="mt-2 text-sm text-gray-600">
                        Selected: {selectedFile.name} ({(selectedFile.size / 1024 / 1024).toFixed(2)} MB)
                    </p>
                )}
            </div>

            {response && response.elements.length > 0 && (
                <div className="bg-white shadow-md rounded-lg p-6">
                    <div className="flex justify-between items-center mb-4">
                        <h2 className="text-xl font-semibold">
                            IFC Building Elements ({response.metadata.total_elements} total)
                        </h2>
                        <div className="text-sm text-gray-500">
                            Page {response.metadata.current_page} of {response.metadata.total_pages}
                        </div>
                    </div>

                    {/* Pagination Controls */}
                    <div className="flex justify-center mb-4 space-x-2">
                        <button
                            onClick={() => setCurrentPage(Math.max(1, currentPage - 1))}
                            disabled={currentPage === 1}
                            className="px-3 py-1 bg-gray-200 rounded disabled:opacity-50"
                        >
                            Previous
                        </button>
                        <span className="px-3 py-1">
                            {currentPage} / {response.metadata.total_pages}
                        </span>
                        <button
                            onClick={() => setCurrentPage(Math.min(response.metadata.total_pages, currentPage + 1))}
                            disabled={currentPage === response.metadata.total_pages}
                            className="px-3 py-1 bg-gray-200 rounded disabled:opacity-50"
                        >
                            Next
                        </button>
                    </div>

                    <div className="overflow-x-auto">
                        <table className="min-w-full divide-y divide-gray-200">
                            <thead className="bg-gray-50">
                                <tr>
                                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                                        ID
                                    </th>
                                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                                        IFC Class
                                    </th>
                                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                                        Object Type
                                    </th>
                                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                                        Properties
                                    </th>
                                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                                        Quantities
                                    </th>
                                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                                        Materials
                                    </th>
                                </tr>
                            </thead>
                            <tbody className="bg-white divide-y divide-gray-200">
                                {response.elements.map((element: IfcElement) => (
                                    <tr key={element.id} className="hover:bg-gray-50">
                                        <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">
                                            {element.id.substring(0, 8)}...
                                        </td>
                                        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                                            {element.ifc_class}
                                        </td>
                                        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                                            {element.object_type}
                                        </td>
                                        <td className="px-6 py-4 text-sm text-gray-500">
                                            {element.properties && Object.keys(element.properties).length > 0 ? (
                                                <details className="cursor-pointer">
                                                    <summary className="font-medium text-gray-700">
                                                        View ({Object.keys(element.properties).length})
                                                    </summary>
                                                    <div className="mt-2 pl-4 space-y-1">
                                                        {Object.entries(element.properties).map(([key, value]) => (
                                                            <div key={key} className="text-xs">
                                                                <span className="font-medium text-gray-600">{key}:</span>{' '}
                                                                <span className="text-gray-500">{String(value)}</span>
                                                            </div>
                                                        ))}
                                                    </div>
                                                </details>
                                            ) : (
                                                <span className="text-gray-400">None</span>
                                            )}
                                        </td>
                                        <td className="px-6 py-4 text-sm text-gray-500">
                                            {element.quantities ? (
                                                <details className="cursor-pointer">
                                                    <summary className="font-medium text-gray-700">
                                                        View quantities
                                                    </summary>
                                                    <div className="mt-2 pl-4 space-y-1">
                                                        {element.quantities.volume && (
                                                            <div className="text-xs">
                                                                <span className="font-medium text-gray-600">Volume:</span>
                                                                {element.quantities.volume.net && (
                                                                    <div className="ml-2">Net: {element.quantities.volume.net} m³</div>
                                                                )}
                                                                {element.quantities.volume.gross && (
                                                                    <div className="ml-2">Gross: {element.quantities.volume.gross} m³</div>
                                                                )}
                                                            </div>
                                                        )}
                                                        {element.quantities.area && (
                                                            <div className="text-xs">
                                                                <span className="font-medium text-gray-600">Area:</span>
                                                                {element.quantities.area.net && (
                                                                    <div className="ml-2">Net: {element.quantities.area.net} m²</div>
                                                                )}
                                                                {element.quantities.area.gross && (
                                                                    <div className="ml-2">Gross: {element.quantities.area.gross} m²</div>
                                                                )}
                                                            </div>
                                                        )}
                                                        {element.quantities.dimensions && (
                                                            <div className="text-xs">
                                                                <span className="font-medium text-gray-600">Dimensions:</span>
                                                                {element.quantities.dimensions.length && (
                                                                    <div className="ml-2">L: {element.quantities.dimensions.length} m</div>
                                                                )}
                                                                {element.quantities.dimensions.width && (
                                                                    <div className="ml-2">W: {element.quantities.dimensions.width} m</div>
                                                                )}
                                                                {element.quantities.dimensions.height && (
                                                                    <div className="ml-2">H: {element.quantities.dimensions.height} m</div>
                                                                )}
                                                            </div>
                                                        )}
                                                    </div>
                                                </details>
                                            ) : (
                                                <span className="text-gray-400">None</span>
                                            )}
                                        </td>
                                        <td className="px-6 py-4 text-sm text-gray-500">
                                            {element.materials && element.materials.length > 0 ? (
                                                <details className="cursor-pointer">
                                                    <summary className="font-medium text-gray-700">
                                                        View ({element.materials.length})
                                                    </summary>
                                                    <div className="mt-2 pl-4 space-y-1">
                                                        {element.materials.map((material, idx) => (
                                                            <div key={idx} className="text-xs text-gray-500">
                                                                {material}
                                                            </div>
                                                        ))}
                                                    </div>
                                                </details>
                                            ) : (
                                                <span className="text-gray-400">None</span>
                                            )}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}
        </div>
    )
} 