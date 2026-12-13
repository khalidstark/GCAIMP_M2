using System.Text;
using DocumentFormat.OpenXml.Packaging;
using DocumentFormat.OpenXml.Presentation;
using DocumentFormat.OpenXml.Wordprocessing;
using Gcaimp.Api.Rag.Clients;
using Gcaimp.Api.Rag.Configuration;
using Gcaimp.Api.Rag.Models;
using UglyToad.PdfPig;
using A = DocumentFormat.OpenXml.Drawing;

namespace Gcaimp.Api.Rag.Ingestion;

public sealed class DocumentTextExtractor(ILlmClient llmClient, RagOptions options)
{
    private const int MinImageBytes = 5 * 1024;
    private const int MaxImagesPerSegment = 4;
    private const int MaxVisionSegmentsPerDocument = 25;

    public Task<IReadOnlyList<ExtractedSegment>> ExtractAsync(
        Stream fileStream,
        string fileName,
        CancellationToken cancellationToken = default) =>
        ExtractCoreAsync(fileStream, fileName, describeImages: true, cancellationToken);

    public Task<IReadOnlyList<ExtractedSegment>> ExtractRawAsync(
        Stream fileStream,
        string fileName,
        CancellationToken cancellationToken = default) =>
        ExtractCoreAsync(fileStream, fileName, describeImages: false, cancellationToken);

    private async Task<IReadOnlyList<ExtractedSegment>> ExtractCoreAsync(
        Stream fileStream,
        string fileName,
        bool describeImages,
        CancellationToken cancellationToken)
    {
        var extension = Path.GetExtension(fileName).ToLowerInvariant();
        IReadOnlyList<ExtractedSegment> rawSegments = extension switch
        {
            ".pdf" => ExtractPdf(fileStream),
            ".pptx" => ExtractPptx(fileStream),
            ".docx" => ExtractDocx(fileStream),
            ".txt" or ".md" => await ExtractPlainTextAsync(fileStream, cancellationToken),
            _ => throw new ArgumentException($"Unsupported extension '{extension}'.", nameof(fileName))
        };

        if (!describeImages || !options.EnableImageExtraction || string.IsNullOrWhiteSpace(options.Chat.ApiKey))
        {
            return rawSegments;
        }

        var enriched = new List<ExtractedSegment>(rawSegments.Count);
        var visionCalls = 0;

        foreach (var segment in rawSegments)
        {
            if (segment.Images.Count > 0 && visionCalls < MaxVisionSegmentsPerDocument)
            {
                visionCalls++;
                var batch = segment.Images.Take(MaxImagesPerSegment).ToList();
                var visualText = await llmClient.DescribeImagesAsync(
                    batch,
                    $"{fileName} (Page/Slide {segment.PageOrSlideNo})",
                    cancellationToken);

                var combinedText = string.IsNullOrWhiteSpace(visualText)
                    ? segment.Text
                    : $"{segment.Text}\n\n[Visual Content: {visualText}]".Trim();

                enriched.Add(segment with { Text = combinedText });
            }
            else
            {
                enriched.Add(segment);
            }
        }

        return enriched;
    }

    private static IReadOnlyList<ExtractedSegment> ExtractPdf(Stream stream)
    {
        using var document = PdfDocument.Open(stream);
        var segments = new List<ExtractedSegment>();

        foreach (var page in document.GetPages())
        {
            var text = page.Text ?? string.Empty;
            var images = new List<ExtractedImage>();
            var imgIndex = 0;

            foreach (var pdfImage in page.GetImages())
            {
                imgIndex++;
                if (TryReadPdfImage(pdfImage, out var bytes, out var mimeType) && bytes.Length >= MinImageBytes)
                {
                    images.Add(new ExtractedImage(bytes, mimeType, $"pdf-p{page.Number}-img{imgIndex}"));
                }
            }

            var heading = FirstNonEmptyLine(text);
            segments.Add(new ExtractedSegment(page.Number, heading, text.Trim(), images));
        }

        return segments;
    }

    private static bool TryReadPdfImage(
        UglyToad.PdfPig.Content.IPdfImage pdfImage,
        out byte[] bytes,
        out string mimeType)
    {
        if (pdfImage.TryGetPng(out var pngBytes) && pngBytes is { Length: > 0 })
        {
            bytes = pngBytes;
            mimeType = "image/png";
            return true;
        }

        var raw = pdfImage.RawBytes.ToArray();
        if (raw.Length >= 3 && raw[0] == 0xFF && raw[1] == 0xD8 && raw[2] == 0xFF)
        {
            bytes = raw;
            mimeType = "image/jpeg";
            return true;
        }

        bytes = [];
        mimeType = string.Empty;
        return false;
    }

    private static IReadOnlyList<ExtractedSegment> ExtractPptx(Stream stream)
    {
        using var presentationDoc = PresentationDocument.Open(stream, false);
        var presentationPart = presentationDoc.PresentationPart;
        if (presentationPart?.Presentation?.SlideIdList is null)
        {
            return [];
        }

        var segments = new List<ExtractedSegment>();
        var slideNumber = 0;

        foreach (var slideId in presentationPart.Presentation.SlideIdList.Elements<SlideId>())
        {
            slideNumber++;
            if (slideId.RelationshipId?.Value is not { Length: > 0 } relId)
            {
                continue;
            }

            if (presentationPart.GetPartById(relId) is not SlidePart slidePart)
            {
                continue;
            }

            var title = ExtractSlideTitle(slidePart);
            var sb = new StringBuilder();

            if (!string.IsNullOrWhiteSpace(title))
            {
                sb.AppendLine(title);
            }

            foreach (var paragraph in slidePart.Slide?.Descendants<A.Paragraph>() ?? [])
            {
                var line = string.Concat(paragraph.Descendants<A.Text>().Select(t => t.Text)).Trim();
                if (!string.IsNullOrWhiteSpace(line) && !string.Equals(line, title, StringComparison.Ordinal))
                {
                    sb.AppendLine(line);
                }
            }

            if (slidePart.NotesSlidePart?.NotesSlide is { } notesSlide)
            {
                var notesLines = notesSlide.Descendants<A.Paragraph>()
                    .Select(p => string.Concat(p.Descendants<A.Text>().Select(t => t.Text)).Trim())
                    .Where(l => !string.IsNullOrWhiteSpace(l))
                    .ToList();

                if (notesLines.Count > 0)
                {
                    sb.AppendLine();
                    sb.AppendLine("[Speaker Notes]");
                    foreach (var note in notesLines)
                    {
                        sb.AppendLine(note);
                    }
                }
            }

            var images = new List<ExtractedImage>();
            var imgIdx = 0;
            foreach (var imagePart in slidePart.ImageParts)
            {
                imgIdx++;
                if (!IsVisionSupportedImageMime(imagePart.ContentType))
                {
                    continue;
                }

                using var imgStream = imagePart.GetStream();
                using var ms = new MemoryStream();
                imgStream.CopyTo(ms);
                var bytes = ms.ToArray();
                if (bytes.Length >= MinImageBytes)
                {
                    images.Add(new ExtractedImage(bytes, imagePart.ContentType, $"slide-{slideNumber}-img{imgIdx}"));
                }
            }

            var text = sb.ToString().Trim();
            var heading = !string.IsNullOrWhiteSpace(title) ? title : FirstNonEmptyLine(text);
            segments.Add(new ExtractedSegment(slideNumber, heading, text, images));
        }

        return segments;
    }

    private static string? ExtractSlideTitle(SlidePart slidePart)
    {
        if (slidePart.Slide is null)
        {
            return null;
        }

        foreach (var shape in slidePart.Slide.Descendants<Shape>())
        {
            var phType = shape.NonVisualShapeProperties?
                .ApplicationNonVisualDrawingProperties?
                .PlaceholderShape?
                .Type?.Value;

            if (phType == PlaceholderValues.Title || phType == PlaceholderValues.CenteredTitle)
            {
                var titleText = string.Join(" ",
                    shape.Descendants<A.Text>().Select(t => t.Text)).Trim();
                if (!string.IsNullOrWhiteSpace(titleText))
                {
                    return titleText;
                }
            }
        }

        return null;
    }

    private static IReadOnlyList<ExtractedSegment> ExtractDocx(Stream stream)
    {
        using var wordDoc = WordprocessingDocument.Open(stream, false);
        var mainPart = wordDoc.MainDocumentPart;
        var body = mainPart?.Document?.Body;
        if (mainPart is null || body is null)
        {
            return [];
        }

        var segments = new List<ExtractedSegment>();
        var currentHeading = "Document";
        var currentText = new StringBuilder();
        var sectionIndex = 1;

        foreach (var element in body.Elements())
        {
            if (element is Paragraph paragraph)
            {
                var text = paragraph.InnerText.Trim();
                if (string.IsNullOrWhiteSpace(text))
                {
                    continue;
                }

                var styleId = paragraph.ParagraphProperties?.ParagraphStyleId?.Val?.Value;
                if (!string.IsNullOrWhiteSpace(styleId) &&
                    styleId.StartsWith("Heading", StringComparison.OrdinalIgnoreCase))
                {
                    if (currentText.Length > 0)
                    {
                        segments.Add(new ExtractedSegment(sectionIndex++, currentHeading, currentText.ToString().Trim(), []));
                        currentText.Clear();
                    }

                    currentHeading = text;
                }

                currentText.AppendLine(text);
            }
            else if (element is Table table)
            {
                foreach (var row in table.Elements<TableRow>())
                {
                    var cells = row.Elements<TableCell>().Select(c => c.InnerText.Trim());
                    var rowLine = string.Join(" | ", cells.Where(c => !string.IsNullOrWhiteSpace(c)));
                    if (!string.IsNullOrWhiteSpace(rowLine))
                    {
                        currentText.AppendLine(rowLine);
                    }
                }
            }
        }

        var images = new List<ExtractedImage>();
        var imgIdx = 0;
        foreach (var imagePart in mainPart.ImageParts)
        {
            imgIdx++;
            if (!IsVisionSupportedImageMime(imagePart.ContentType))
            {
                continue;
            }

            using var imgStream = imagePart.GetStream();
            using var ms = new MemoryStream();
            imgStream.CopyTo(ms);
            var bytes = ms.ToArray();
            if (bytes.Length >= MinImageBytes)
            {
                images.Add(new ExtractedImage(bytes, imagePart.ContentType, $"docx-img{imgIdx}"));
            }
        }

        if (currentText.Length > 0 || images.Count > 0)
        {
            segments.Add(new ExtractedSegment(sectionIndex, currentHeading, currentText.ToString().Trim(), images));
        }

        return segments;
    }

    private static async Task<IReadOnlyList<ExtractedSegment>> ExtractPlainTextAsync(
        Stream stream,
        CancellationToken cancellationToken)
    {
        using var reader = new StreamReader(stream, Encoding.UTF8, detectEncodingFromByteOrderMarks: true, leaveOpen: true);
        var content = await reader.ReadToEndAsync(cancellationToken);
        if (string.IsNullOrWhiteSpace(content))
        {
            return [];
        }

        var lines = content.Replace("\r\n", "\n").Split('\n');
        var segments = new List<ExtractedSegment>();
        var buffer = new StringBuilder();
        string? heading = null;
        var sectionNo = 1;

        foreach (var line in lines)
        {
            if (line.TrimStart().StartsWith('#'))
            {
                if (buffer.Length > 0)
                {
                    segments.Add(new ExtractedSegment(sectionNo++, heading ?? $"Section {sectionNo - 1}", buffer.ToString().Trim(), []));
                    buffer.Clear();
                }

                heading = line.Trim().TrimStart('#').Trim();
            }

            buffer.AppendLine(line);
        }

        if (buffer.Length > 0)
        {
            segments.Add(new ExtractedSegment(sectionNo, heading ?? FirstNonEmptyLine(buffer.ToString()), buffer.ToString().Trim(), []));
        }

        return segments;
    }

    private static bool IsVisionSupportedImageMime(string? contentType) =>
        contentType is "image/png" or "image/jpeg" or "image/jpg" or "image/webp" or "image/gif";

    private static string? FirstNonEmptyLine(string text)
    {
        if (string.IsNullOrWhiteSpace(text))
        {
            return null;
        }

        foreach (var raw in text.Split('\n'))
        {
            var trimmed = raw.Trim();
            if (!string.IsNullOrWhiteSpace(trimmed))
            {
                return trimmed.Length <= 120 ? trimmed : trimmed[..120].TrimEnd() + "...";
            }
        }

        return null;
    }
}
