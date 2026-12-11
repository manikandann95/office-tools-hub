export interface DiagramTemplate {
  id: string;
  label: string;
  code: string;
}

export const DIAGRAM_TEMPLATES: DiagramTemplate[] = [
  {
    id: 'flowchart',
    label: 'Flowchart',
    code: `flowchart TD
  A["Upload Document"] --> B{"Contains Scanned Pages?"}
  B -->|Yes| C["Run Browser OCR"]
  B -->|No| D["Extract Text Layer"]
  C --> E["Review & Edit Preview"]
  D --> E
  E --> F["Export Word / PDF"]`,
  },
  {
    id: 'sequence',
    label: 'Sequence Diagram',
    code: `sequenceDiagram
  autonumber
  participant U as User Browser
  participant W as Web Worker
  participant C as Local Cache
  U->>W: Submit Request
  W->>C: Check Cached Model
  alt Model Cached
    C-->>W: Return Local Weights
  else First Visit
    W-->>U: Stream Download Progress
  end
  W-->>U: Return Result Privately`,
  },
  {
    id: 'erDiagram',
    label: 'ER Diagram',
    code: `erDiagram
  USER ||--o{ DOCUMENT : uploads
  DOCUMENT ||--|{ PAGE : contains
  DOCUMENT {
    string id PK
    string filename
    int page_count
  }
  PAGE {
    int page_number
    string status
  }`,
  },
  {
    id: 'classDiagram',
    label: 'Class Diagram',
    code: `classDiagram
  class DocumentProcessor {
    +String fileName
    +inspect()
    +export()
  }
  class PdfConverter {
    +toDocx()
    +toImages()
  }
  class PiiRedactor {
    +autoDetect()
    +applyBoxes()
  }
  DocumentProcessor <|-- PdfConverter
  DocumentProcessor <|-- PiiRedactor`,
  },
  {
    id: 'stateDiagram',
    label: 'State Diagram',
    code: `stateDiagram-v2
  [*] --> Draft
  Draft --> InReview : Submit
  InReview --> ChangesRequested : Reject
  ChangesRequested --> InReview : Resubmit
  InReview --> Approved : Approve
  Approved --> [*]`,
  },
  {
    id: 'gantt',
    label: 'Gantt Chart',
    code: `gantt
  title Office Tools Rollout
  dateFormat  YYYY-MM-DD
  section Core PDF
    PDF Manipulator     :done, a1, 2026-12-01, 2d
    PDF to DOCX + OCR   :done, a2, after a1, 2d
    PDF to Image        :done, a3, after a2, 1d
  section Text & Media
    Grammar & Translate :done, b1, after a3, 2d
    Diagram & OCR Tools :active, b2, after b1, 3d`,
  },
  {
    id: 'pie',
    label: 'Pie Chart',
    code: `pie title Browser Tools Usage
  "PDF Utilities" : 42
  "Image Tools" : 26
  "Writing & Grammar" : 20
  "Diagrams & Calendars" : 12`,
  },
  {
    id: 'mindmap',
    label: 'Mindmap',
    code: `mindmap
  root((OfficeTools Hub))
    PDF
      Merge & Reorder
      PDF to DOCX
      PDF to Image
    Writing
      Paraphraser
      Grammar en-IN
      Translator
    Visual
      Image Converter
      Image Cropper
      Text to Diagram`,
  },
];
