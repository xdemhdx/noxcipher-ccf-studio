# NoxCipher — Microsoft Sentinel CCF Builder

## Project Objective

Build a professional, browser-based, drag-and-drop Microsoft Sentinel Codeless Connector Framework (CCF) builder that allows security engineers to visually design, configure, validate, and export custom REST API data connectors.

The application should eliminate the need to manually construct complex CCF JSON configurations and ARM templates.

## 1. User Interface

Create a modern, dark-themed engineering workspace inspired by visual workflow editors.

Use the following layout:

- **Left sidebar:** Draggable connector components.
- **Central canvas:** Visual connector workflow with connected nodes.
- **Right sidebar:** Configuration properties for the selected node.
- **Bottom panel:** Validation results, generated JSON, and diagnostic messages.
- **Top toolbar:** Project management, import, export, validation, undo, and redo.

Use the NoxCipher brand identity with a professional cybersecurity aesthetic. Avoid excessive gradients, oversized components, and unnecessary animations.

## 2. Drag-and-Drop Components

Organize components into the following categories:

### Authentication

- Basic Authentication
- API Key
- OAuth 2.0 Client Credentials
- OAuth 2.0 Authorization Code
- OAuth 2.0 Refresh Token
- No Authentication

### API Configuration

- REST API endpoint
- HTTP method
- Request headers
- Query parameters
- Request body
- Dynamic parameters
- Polling interval
- Time window configuration

### Pagination

- Next-page URL
- Continuation token
- Cursor-based pagination
- Offset-based pagination
- Page-number pagination

### Data Processing

- JSON response extraction
- JSON path configuration
- Event array selection
- Field mapping
- Timestamp mapping
- KQL transformation

### Azure Resources

- Custom Log Analytics table
- Data Collection Rule (DCR)
- Data Collection Endpoint (DCE), where applicable
- CCF data connector definition
- CCF data connector instance
- Connector user interface configuration

Clearly distinguish natively supported CCF capabilities from conceptual or unsupported components. Do not generate undocumented properties.

## 3. Visual Workflow

Allow users to connect nodes into a logical data ingestion workflow:

Authentication → API Request → Pagination → Response Extraction → Data Transformation → DCR → Log Analytics Table.

Each node must have:

- Configuration fields
- Input and output connection points
- Validation status
- Configuration preview
- Contextual documentation
- Duplicate and delete options

Prevent incompatible connections and highlight missing dependencies.

## 4. Authentication Configuration

Provide dynamic configuration forms based on the selected authentication method.

For OAuth, include applicable fields such as:

- Grant type
- Token endpoint
- Authorization endpoint
- Client ID
- Client secret
- Scope
- Refresh token configuration
- Redirect URI
- Access token extraction

Support parameterized secret inputs. Never embed actual credentials in exported templates or persist secrets in browser storage.

## 5. API Testing Playground

Create an integrated API testing interface similar in functionality to an API development client.

Allow users to:

- Configure and inspect HTTP requests.
- Provide temporary authentication credentials.
- Execute test requests using a secure, optional development backend.
- Inspect HTTP status codes and response headers.
- Format JSON responses.
- Identify the event array.
- Test pagination.
- Inspect decoded JWT claims locally.
- Generate a proposed table schema from sample responses.

Handle CORS restrictions and never transmit credentials through an untrusted public proxy.

Provide a mock API testing mode that works entirely in the browser.

## 6. Schema Designer

Allow users to automatically generate a Log Analytics table schema from a sample JSON response.

Support:

- Column names
- Azure Monitor data types
- TimeGenerated configuration
- Nested JSON objects
- Dynamic columns
- Field renaming
- Sample data preview
- KQL transformation editor
- Source-to-destination field mapping

## 7. Code Generation Engine

Generate valid, deployment-ready artifacts from the visual configuration.

Supported export formats:

- Complete ARM deployment template
- ARM parameters file
- CCF connector definition JSON
- CCF connector instance JSON
- Custom table definition
- DCR definition
- KQL transformation
- Microsoft Sentinel Content Hub packaging structure
- Project configuration JSON

Allow users to view the generated code in real time, copy individual artifacts, or download the complete connector as a ZIP package.

All templates must use appropriate parameterization, resource dependencies, secure parameters, and supported Azure resource API versions.

## 8. Import Existing Connectors

Allow users to import existing ARM templates and CCF connector JSON files.

Reconstruct supported configurations into visual nodes.

Preserve unrecognized properties and clearly identify configurations that cannot be represented visually.

Support round-trip editing without silently losing existing configuration.

## 9. Validation Engine

Implement validation for:

- Required configuration fields
- Authentication compatibility
- Unsupported CCF properties
- Invalid JSON paths
- Missing resource dependencies
- Invalid table schemas
- DCR stream mismatches
- Template parameter references
- ARM template structure
- Unsupported pagination configurations
- Potential credential exposure

Separate errors, warnings, and informational recommendations.

## 10. Built-in Connector Examples

Include reusable templates demonstrating:

- API Key authentication
- Basic authentication
- OAuth 2.0 Client Credentials
- OAuth 2.0 Authorization Code with refresh tokens
- Paginated REST API ingestion
- Custom JSON audit log ingestion

Each example must be editable and clearly labeled as a demonstration.

## 11. Technology Stack

Use:

- React
- TypeScript
- Vite
- React Flow / XYFlow for the visual canvas
- Tailwind CSS
- Monaco Editor for JSON and KQL
- Zustand for application state
- Zod and JSON Schema for validation
- JSZip for artifact exports
- Lucide icons
- IndexedDB for saving non-sensitive project configurations

The frontend must be deployable to Cloudflare Pages.

Keep any API testing backend optional and separate from the static frontend.

## 12. Technical Accuracy

Before implementation, review the latest official Microsoft documentation and existing Microsoft Sentinel CCF connectors in the Azure/Azure-Sentinel GitHub repository.

Use those sources to establish the supported authentication methods, pagination mechanisms, resource schemas, API versions, and deployment structure.

Do not invent CCF properties or assume that all generic REST API capabilities are supported by Microsoft Sentinel.

Maintain a centralized CCF capability registry so future framework changes can be incorporated without redesigning the application.

## 13. Implementation Requirements

- Build a fully functional application, not just a UI mockup.
- Use a modular, extensible architecture.
- Implement live JSON generation.
- Implement undo and redo.
- Include autosave for non-sensitive project configurations.
- Include unit tests for the template generation and validation engines.
- Include a README with installation, development, and deployment instructions.
- Do not require user registration.
- Do not hardcode Azure subscription IDs, tenant IDs, resource groups, or credentials.
- Prioritize the desktop engineering experience.

The final product should allow a security engineer to design a complete Microsoft Sentinel CCF connector visually and export it for deployment into their own Azure environment.

Project name: NoxCipher CCF Studio

Target domain: ccf.noxcipher.site

License: MIT
