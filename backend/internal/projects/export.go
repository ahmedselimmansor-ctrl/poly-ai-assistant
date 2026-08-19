package projects

// NOTE: "export" in this filename refers to the Go *exported* identifier
// below, not any project data-export feature (there is none). This file only
// re-exports the upload pipeline's text extraction for use by other services.

// ExtractFileText exposes the upload pipeline's text extraction (PDF via the
// pure-Go parser, plus text-ish formats with a binary sniff) to other
// services. Used by the Presentation studio to turn an uploaded brief into
// generation context. Returns "" when nothing extractable.
func ExtractFileText(mime, name string, body []byte) string {
	return extractText(mime, name, body)
}
