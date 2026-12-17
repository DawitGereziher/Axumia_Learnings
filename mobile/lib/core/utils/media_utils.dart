/// The 11-character YouTube id in a watch, short, embed or shorts address (or a bare id).
String? extractYoutubeVideoId(String? url) {
  if (url == null || url.trim().isEmpty) return null;
  final clean = url.trim();
  final short = RegExp(r'youtu\.be/([a-zA-Z0-9_\-]{11})').firstMatch(clean);
  if (short != null) return short.group(1);

  final long = RegExp(r'(?:watch\?v=|embed/|v/|shorts/)([a-zA-Z0-9_\-]{11})').firstMatch(clean);
  if (long != null) return long.group(1);

  if (RegExp(r'^[a-zA-Z0-9_\-]{11}$').hasMatch(clean)) return clean;
  return null;
}

/// Readable text from a lesson body that may hold HTML from the web editor.
String plainTextFromHtml(String? html) {
  if (html == null) return '';
  var text = html
      .replaceAll(RegExp(r'<\s*br\s*/?>', caseSensitive: false), '\n')
      .replaceAll(RegExp(r'</\s*(p|div|h[1-6]|li|ul|ol|blockquote)\s*>', caseSensitive: false), '\n')
      .replaceAll(RegExp(r'<\s*li[^>]*>', caseSensitive: false), '• ')
      .replaceAll(RegExp(r'<[^>]+>'), '');
  const entities = {
    '&nbsp;': ' ',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&#39;': "'",
    '&apos;': "'",
    '&amp;': '&',
  };
  entities.forEach((k, v) => text = text.replaceAll(k, v));
  return text
      .split('\n')
      .map((l) => l.trimRight())
      .join('\n')
      .replaceAll(RegExp(r'\n{3,}'), '\n\n')
      .trim();
}

/// Escapes text for use inside an HTML attribute.
String htmlAttribute(String value) => value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
