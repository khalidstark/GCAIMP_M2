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
        var skippedTextSegments = new List<ExtractedSegment>();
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

            if (segment.Images.Count == 0 && IsDegenerateTextChunk(normalized))
            {
                skippedTextSegments.Add(segment);
                continue;
            }

            AppendSegmentTextChunks(chunks, segment, normalized, targetTokens, overlapTokens, ref chunkIndex);
        }

        if (chunks.Count == 0 && skippedTextSegments.Count > 0)
        {
            foreach (var segment in skippedTextSegments)
            {
                AppendSegmentTextChunks(
                    chunks,
                    segment,
                    NormalizeWhitespace(segment.Text),
                    targetTokens,
                    overlapTokens,
                    ref chunkIndex);
            }
        }

        return chunks;
    }

    private static void AppendSegmentTextChunks(
        List<TextChunk> chunks,
        ExtractedSegment segment,
        string normalized,
        int targetTokens,
        int overlapTokens,
        ref int chunkIndex)
    {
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

    private static bool IsDegenerateTextChunk(string normalized)
    {
        var alnumCount = normalized.Count(char.IsLetterOrDigit);
        if (alnumCount < 15)
        {
            return true;
        }

        var wordCount = normalized.Split(' ', StringSplitOptions.RemoveEmptyEntries).Length;
        return wordCount < 3;
    }

    public IReadOnlyList<(int QuestionNumber, string QuestionText)> SplitExamQuestions(string examText)
    {
        if (string.IsNullOrWhiteSpace(examText))
        {
            return [];
        }

        var normalized = examText.Replace("\r\n", "\n");
        var lines = normalized.Split('\n');

        var hasExplicitQuestionOne = lines.Any(line => IsExplicitTitledQuestionHeader(line) == 1);
        var lineQuestions = hasExplicitQuestionOne
            ? SplitByLineHeader(lines, IsExplicitTitledQuestionHeader)
            : SplitByLineHeader(lines, IsExplicitOrNumericQuestionHeader, discardPriorOnNumberRestart: true);
        if (lineQuestions.Count > 0)
        {
            return lineQuestions;
        }

        var inlineQuestions = SplitByInlineExplicitHeaders(normalized);
        if (inlineQuestions.Count > 0)
        {
            return inlineQuestions;
        }

        return [(1, NormalizeWhitespace(examText))];
    }

    public IReadOnlyList<int> FindQuestionNumbers(string text)
    {
        if (string.IsNullOrWhiteSpace(text))
        {
            return [];
        }

        var normalized = text.Replace("\r\n", "\n");
        var lines = normalized.Split('\n');
        var hasExplicitQuestionOne = lines.Any(line => IsExplicitTitledQuestionHeader(line) == 1);
        var lineQuestions = hasExplicitQuestionOne
            ? SplitByLineHeader(lines, IsExplicitTitledQuestionHeader)
            : SplitByLineHeader(lines, IsExplicitOrNumericQuestionHeader, discardPriorOnNumberRestart: true);
        if (lineQuestions.Count > 0)
        {
            return lineQuestions.Select(item => item.QuestionNumber).Distinct().ToList();
        }

        var inlineQuestions = SplitByInlineExplicitHeaders(normalized);
        return inlineQuestions.Select(item => item.QuestionNumber).Distinct().ToList();
    }

    private static IReadOnlyList<(int QuestionNumber, string QuestionText)> SplitByLineHeader(
        string[] lines,
        Func<string, int?> headerParser,
        bool discardPriorOnNumberRestart = false)
    {
        var order = new List<int>();
        var buffers = new Dictionary<int, StringBuilder>();
        var currentNum = 0;

        foreach (var line in lines)
        {
            var parsed = headerParser(line);
            if (parsed is int parsedNum)
            {
                if (discardPriorOnNumberRestart && parsedNum == 1 && buffers.ContainsKey(1))
                {
                    order.Clear();
                    buffers.Clear();
                }

                currentNum = parsedNum;
                if (!buffers.TryGetValue(currentNum, out var existing))
                {
                    existing = new StringBuilder();
                    buffers[currentNum] = existing;
                    order.Add(currentNum);
                }

                existing.AppendLine(line);
            }
            else if (currentNum > 0)
            {
                buffers[currentNum].AppendLine(line);
            }
        }

        return order
            .Select(number => (number, buffers[number].ToString().Trim()))
            .Where(item => !string.IsNullOrWhiteSpace(item.Item2))
            .ToList();
    }

    private static IReadOnlyList<(int QuestionNumber, string QuestionText)> SplitByInlineExplicitHeaders(string text)
    {
        var matches = InlineExplicitQuestionRegex().Matches(text)
            .Where(match => int.TryParse(match.Groups[1].Value, out var n) && n > 0)
            .ToList();
        if (matches.Count == 0)
        {
            return [];
        }

        var order = new List<int>();
        var buffers = new Dictionary<int, StringBuilder>();

        for (var i = 0; i < matches.Count; i++)
        {
            var match = matches[i];
            var questionNumber = int.Parse(match.Groups[1].Value);
            var start = match.Index;
            var end = i + 1 < matches.Count ? matches[i + 1].Index : text.Length;
            var slice = text[start..end].Trim();
            if (string.IsNullOrWhiteSpace(slice))
            {
                continue;
            }

            if (!buffers.TryGetValue(questionNumber, out var existing))
            {
                existing = new StringBuilder();
                buffers[questionNumber] = existing;
                order.Add(questionNumber);
            }

            existing.AppendLine(slice);
        }

        return order
            .Select(number => (number, buffers[number].ToString().Trim()))
            .Where(item => !string.IsNullOrWhiteSpace(item.Item2))
            .ToList();
    }

    private static int? IsExplicitTitledQuestionHeader(string line)
    {
        if (SolutionHeaderPrefixRegex().IsMatch(line))
        {
            return null;
        }

        var match = ExplicitTitledQuestionRegex().Match(line);
        return match.Success && int.TryParse(match.Groups[1].Value, out var number) && number > 0
            ? number
            : null;
    }

    private static int? IsExplicitOrNumericQuestionHeader(string line) =>
        IsExplicitTitledQuestionHeader(line) ?? IsNumericQuestionHeader(line);

    private static int? IsNumericQuestionHeader(string line)
    {
        if (SolutionHeaderPrefixRegex().IsMatch(line))
        {
            return null;
        }

        var match = QuestionHeaderRegex().Match(line);
        return match.Success && int.TryParse(match.Groups[1].Value, out var number) && number > 0
            ? number
            : null;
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

    [GeneratedRegex(@"^\s*(?:Solution|Answer)\b", RegexOptions.IgnoreCase)]
    private static partial Regex SolutionHeaderPrefixRegex();

    [GeneratedRegex(@"^\s*(?:Question|Exercise|Problem|Task|Part)\s*#?\s*(\d{1,3})\b(?:\s*[\.\)\:\-\(]|\s*$)", RegexOptions.IgnoreCase)]
    private static partial Regex ExplicitTitledQuestionRegex();

    [GeneratedRegex(@"^\s*(?:Q\s*)?(\d{1,3})[\.\)\:\-]\s+", RegexOptions.IgnoreCase)]
    private static partial Regex QuestionHeaderRegex();

    [GeneratedRegex(@"(?<!Solution)(?<!Answer)(?:Exercise|Question|Problem)\s*(\d{1,3})\s*(?:\(|[\.\)\:\-])", RegexOptions.IgnoreCase)]
    private static partial Regex InlineExplicitQuestionRegex();

    [GeneratedRegex(@"\s+")]
    private static partial Regex MultiWhitespaceRegex();
}
