using System.Diagnostics;
using System.Reflection;
using System.Reflection.Metadata;
using System.Reflection.Metadata.Ecma335;
using System.Text;
using System.Text.RegularExpressions;

namespace Playground;

/// <summary>
/// Formats unhandled exceptions with file names and line numbers. The browser
/// runtime only knows IL offsets, so the lines are looked up in the symbols.
/// </summary>
public static partial class ExceptionFormatter
{
    public static string Format(Exception exception, Assembly student, byte[] symbols)
    {
        using var provider = MetadataReaderProvider.FromPortablePdbStream(new MemoryStream(symbols));
        var reader = provider.GetMetadataReader();

        var result = new StringBuilder();
        for (var current = exception; current is not null; current = current.InnerException)
        {
            result.Append(current == exception ? "" : "\n ---> ")
                .Append(current.GetType().FullName).Append(": ").Append(current.Message);
            foreach (var frame in new StackTrace(current, false).GetFrames())
            {
                if (frame.GetMethod() is { DeclaringType: { } type } method && !IsPlumbing(type))
                {
                    var parameters = string.Join(", ", method.GetParameters()
                        .Where(p => !IsCompilerGenerated(p.ParameterType.Name))
                        .Select(p => $"{p.ParameterType.Name} {p.Name}"));
                    result.Append($"\n   at {GetName(method, type)}({parameters})");
                    if (type.Assembly == student && FindLine(reader, method, frame.GetILOffset()) is { } position)
                    {
                        result.Append($" in {position.File}:line {position.Line}");
                    }
                }
            }
        }

        return result.ToString();
    }

    // Students should see their own frames, not how the playground and the
    // async machinery called them.
    private static bool IsPlumbing(Type type)
        => type.Assembly == typeof(ExceptionFormatter).Assembly
            || type.Namespace is "System.Reflection" or "System.Runtime.CompilerServices" or "System.Runtime.ExceptionServices";

    private static bool IsCompilerGenerated(string name) => name.StartsWith('<');

    /// <summary>Undoes the names the compiler makes up for local functions, lambdas and async methods.</summary>
    private static string GetName(MethodBase method, Type type)
    {
        var name = method.Name;
        while (IsCompilerGenerated(type.Name) && type.DeclaringType is { } outer)
        {
            // The body of an async method or iterator is MoveNext of a nested class <Method>d__1.
            name = name == "MoveNext" ? type.Name : name;
            type = outer;
        }

        if (LocalFunction().Match(name) is { Success: true } localFunction)
        {
            name = localFunction.Groups[1].Value;
        }
        else if (name.Contains(">b__"))
        {
            name = "lambda";
        }
        else if (IsCompilerGenerated(name))
        {
            name = name.TrimStart('<').Split('>')[0];
        }

        // Without the type arguments, which would include full assembly names.
        type = type.IsGenericType ? type.GetGenericTypeDefinition() : type;
        return $"{type.FullName}.{name}";
    }

    [GeneratedRegex(@">g__([^|]+)\|")]
    private static partial Regex LocalFunction();

    private static (string File, int Line)? FindLine(MetadataReader reader, MethodBase method, int ilOffset)
    {
        var handle = ((MethodDefinitionHandle)MetadataTokens.Handle(method.MetadataToken)).ToDebugInformationHandle();
        SequencePoint? best = null;
        foreach (var point in reader.GetMethodDebugInformation(handle).GetSequencePoints())
        {
            if (!point.IsHidden && (best is null || point.Offset <= ilOffset))
            {
                best = point;
            }
        }

        return best is { } found
            ? (reader.GetString(reader.GetDocument(found.Document).Name), found.StartLine)
            : null;
    }
}
