using System.Globalization;
using System.Reflection;
using System.Text;
using Microsoft.CodeAnalysis;

namespace Playground;

/// <summary>
/// Microsoft's descriptions of a library. The XML files have several megabytes,
/// so only the positions of the members are remembered, not the parsed content.
/// </summary>
public sealed class LibraryDocumentation(string library) : DocumentationProvider
{
    private byte[] xml = [];
    private Dictionary<string, Range>? members;

    protected override string GetDocumentationForSymbol(string id, CultureInfo culture, CancellationToken cancellationToken)
    {
        members ??= FindMembers();
        return members.TryGetValue(id, out var range) ? Encoding.UTF8.GetString(xml.AsSpan(range)) : "";
    }

    private Dictionary<string, Range> FindMembers()
    {
        var result = new Dictionary<string, Range>();
        using var stream = Assembly.Load("PlaygroundDocumentation").GetManifestResourceStream($"{library}.xml");
        if (stream is null)
        {
            return result;
        }

        xml = new byte[stream.Length];
        stream.ReadExactly(xml);
        var startTag = "<member name=\""u8;
        var endTag = "</member>"u8;
        for (var position = 0; xml.AsSpan(position).IndexOf(startTag) is >= 0 and var offset;)
        {
            var start = position + offset;
            var idStart = start + startTag.Length;
            var idLength = xml.AsSpan(idStart).IndexOf((byte)'"');
            position = idStart + xml.AsSpan(idStart).IndexOf(endTag) + endTag.Length;
            result[Encoding.UTF8.GetString(xml, idStart, idLength)] = start..position;
        }

        return result;
    }

    public override bool Equals(object? obj) => ReferenceEquals(this, obj);
    public override int GetHashCode() => library.GetHashCode();
}
