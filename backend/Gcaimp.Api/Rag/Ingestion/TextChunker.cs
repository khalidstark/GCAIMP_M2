using System.Text;
using System.Text.RegularExpressions;
using Gcaimp.Api.Rag.Models;

namespace Gcaimp.Api.Rag.Ingestion;

public sealed partial class TextChunker
{
    public IReadOnlyList<TextChunk> ChunkSegments(
        IReadOnlyList<ExtractedSegment> segments,
        int targetTokens = 450,
        int overlapTokens = 75)
    {
        if (targetTokens <= 0) throw new ArgumentOutOfRangeException(nameof(targetTokens));
        if (overlapTokens < 0 || overlapTokens >= targetTokens) throw new ArgumentOutOfRangeException(nameof(overlapTokens));

        var chunks = new List<TextChunk>();
        var chunkIndex = 0;

        foreach (var segment in segments)
        {
            var normalized = NormalizeWhitespace(segment.Text);
            if (string.IsNullOrWhiteSpace(normalized))
            {
                if (segment.Images.Count > 0)
                {
                    var imageOnlyText = string.IsNullOrWhiteSpace(segment.Heading)
                        ? $"Visual content on page or slide {segment.PageOrSlideNo}"
                        : $"Visual content: {segment.Heading}";
                    chunks.Add(new TextChunk(
                        chunkIndex++,
                        segment.PageOrSlideNo,
                        segment.Heading,
                        imageOnlyText,
                        EstimateTokens(imageOnlyText),
                        segment.Images));
                }

                continue;
            }

            var segmentStart = chunks.Count;
            var words = normalized.Split(' ', StringSplitOptions.RemoveEmptyEntries);
            // Approximate ~0.75 words per token -> ~1.33 tokens per word; using word count * 4/3 or char/4.
            var maxWords = Math.Max(40, (int)(targetTokens * 0.75));
            var overlapWords = Math.Max(0, (int)(overlapTokens * 0.75));
            var step = Math.Max(1, maxWords - overlapWords);

            for (var start = 0; start < words.Length; start += step)
            {
                var count = Math.Min(maxWords, words.Length - start);
                var slice = string.Join(' ', words, start, count);
                var tokenEstimate = EstimateTokens(slice);

                chunks.Add(new TextChunk(
                    chunkIndex++,
                    segment.PageOrSlideNo,
                    segment.Heading,
                    slice,
                    tokenEstimate));

                if (start + count >= words.Length)
                {
                    break;
                }
            }

            if (segment.Images.Count > 0 && chunks.Count > segmentStart)
            {
                chunks[^1] = chunks[^1] with { Images = segment.Images };
            }
        }

        return chunks;
    }

    public IReadOnlyList<(int QuestionNumber, string QuestionText)> SplitExamQuestions(string examText)
    {
        if (string.IsNullOrWhiteSpace(examText))
        {
            return [];
        }

        var lines = examText.Replace("\r\n", "\n").Split('\n');
        var questions = new List<(int Number, string Text)>();
        var currentNum = 0;
        var buffer = new StringBuilder();

        foreach (var line in lines)
        {
            var match = QuestionHeaderRegex().Match(line);
            if (match.Success && int.TryParse(match.Groups[1].Value, out var parsedNum))
            {
                if (buffer.Length > 0 && currentNum > 0)
                {
                    questions.Add((currentNum, buffer.ToString().Trim()));
                    buffer.Clear();
                }

                currentNum = parsedNum;
                buffer.AppendLine(line);
            }
            else
            {
                if (currentNum == 0 && !string.IsNullOrWhiteSpace(line))
                {
                    // Skip exam header instructions before Question 1 unless no numbered questions exist.
                    buffer.AppendLine(line);
                }
                else if (currentNum > 0)
                {
                    buffer.AppendLine(line);
                }
            }
        }

        if (currentNum > 0 && buffer.Length > 0)
        {
            questions.Add((currentNum, buffer.ToString().Trim()));
        }

        if (questions.Count == 0)
        {
            return [(1, NormalizeWhitespace(examText))];
        }

        return questions;
    }

    public IReadOnlyList<int> FindQuestionNumbers(string text)
    {
        if (string.IsNullOrWhiteSpace(text))
        {
            return [];
        }

        return text.Replace("\r\n", "\n")
            .Split('\n')
            .Select(line => QuestionHeaderRegex().Match(line))
            .Where(match => match.Success && int.TryParse(match.Groups[1].Value, out _))
            .Select(match => int.Parse(match.Groups[1].Value))
            .Distinct()
            .ToList();
    }

    public IReadOnlyList<TopicOutlineItem> BuildOutline(IReadOnlyList<ExtractedSegment> segments, int maxItems = 50)
    {
        var items = new List<TopicOutlineItem>();
        foreach (var segment in segments)
        {
            if (items.Count >= maxItems)
            {
                break;
            }

            var clean = NormalizeWhitespace(segment.Text);
            if (string.IsNullOrWhiteSpace(clean) && string.IsNullOrWhiteSpace(segment.Heading))
            {
                continue;
            }

            var topic = !string.IsNullOrWhiteSpace(segment.Heading)
                ? segment.Heading.Trim()
                : Truncate(clean, 90);

            var summary = Truncate(clean, 220);
            items.Add(new TopicOutlineItem(segment.PageOrSlideNo, topic, summary));
        }

        return items;
    }

    public static int EstimateTokens(string text) =>
        string.IsNullOrWhiteSpace(text) ? 0 : Math.Max(1, (int)Math.Ceiling(text.Length / 4.0));

    private static string NormalizeWhitespace(string text) =>
        MultiWhitespaceRegex().Replace(text, " ").Trim();

    private static string Truncate(string text, int maxLen) =>
        text.Length <= maxLen ? text : text[..maxLen].TrimEnd() + "...";

    [GeneratedRegex(@"^\s*(?:Q(?:uestion)?\s*)?(\d{1,3})[\.\)\:\-]\s+", RegexOptions.IgnoreCase)]
    private static partial Regex QuestionHeaderRegex();

    [GeneratedRegex(@"\s+")]
    private static partial Regex MultiWhitespaceRegex();
}
