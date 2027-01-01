export type EditorToolMode =
  | 'select'
  | 'text'
  | 'image'
  | 'highlight'
  | 'draw'
  | 'rect'
  | 'whiteout';

export type FontFamilyOption = 'sans' | 'serif' | 'mono';

export interface TextAnnotation {
  id: string;
  kind: 'text';
  pageNumber: number;
  x: number; // normalized 0..1 top-left
  y: number;
  width: number;
  height: number;
  text: string;
  fontSizePt: number;
  fontFamily: FontFamilyOption;
  bold: boolean;
  italic: boolean;
  color: string;
  fillBackground: boolean;
}

export interface ImageAnnotation {
  id: string;
  kind: 'image';
  pageNumber: number;
  x: number;
  y: number;
  width: number;
  height: number;
  dataUrl: string;
  naturalWidth: number;
  naturalHeight: number;
  label: string;
}

export interface HighlightAnnotation {
  id: string;
  kind: 'highlight';
  pageNumber: number;
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
  opacity: number;
}

export interface RectAnnotation {
  id: string;
  kind: 'rect' | 'whiteout';
  pageNumber: number;
  x: number;
  y: number;
  width: number;
  height: number;
  strokeColor: string;
  strokeWidth: number;
  fillColor: string | null;
}

export interface InkAnnotation {
  id: string;
  kind: 'ink';
  pageNumber: number;
  points: Array<{ x: number; y: number }>;
  color: string;
  strokeWidth: number;
}

export type PdfAnnotation =
  | TextAnnotation
  | ImageAnnotation
  | HighlightAnnotation
  | RectAnnotation
  | InkAnnotation;

export interface RenderedEditorPage {
  pageNumber: number;
  previewUrl: string;
  widthPx: number;
  heightPx: number;
  visualWidthPt: number;
  visualHeightPt: number;
  hasSelectableText: boolean;
}

export interface LoadedEditorDocument {
  projectId: string;
  fileName: string;
  baseName: string;
  pageCount: number;
  pdfBytes: Uint8Array;
  pages: RenderedEditorPage[];
}

export interface SavedSignatureItem {
  id: string;
  name: string;
  dataUrl: string;
  width: number;
  height: number;
  createdAt: number;
}

export interface StoredPdfProjectMeta {
  id: string;
  fileName: string;
  pageCount: number;
  annotationCount: number;
  updatedAt: number;
  fileSize: number;
}

export interface StoredPdfProject extends StoredPdfProjectMeta {
  pdfBytes: Uint8Array;
  annotations: PdfAnnotation[];
}
