using System.Reflection;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.Emit;
using Microsoft.CodeAnalysis.Text;

namespace Playground;

/// <summary>Positions are 1-based, like in Monaco and in compiler output.</summary>
public record PlaygroundDiagnostic(
    string File, string Id, string Severity, string Message,
    int StartLine, int StartColumn, int EndLine, int EndColumn);

public record CompiledProgram(byte[] Assembly, byte[] Symbols, string EntryPointName);

/// <summary>Compiles student files with the settings of a new .NET console project.</summary>
public static class Compiler
{
    internal static readonly CSharpParseOptions parseOptions = new(LanguageVersion.Latest);

    internal static readonly CSharpCompilationOptions compilationOptions = new(
        OutputKind.ConsoleApplication,
        // Debug keeps the line numbers in stack traces exact.
        optimizationLevel: OptimizationLevel.Debug,
        nullableContextOptions: NullableContextOptions.Enable,
        // Browser WebAssembly has a single thread.
        concurrentBuild: false);

    internal static readonly SyntaxTree implicitUsings = CSharpSyntaxTree.ParseText(
        """
        global using System;
        global using System.Collections.Generic;
        global using System.IO;
        global using System.Linq;
        global using System.Net.Http;
        global using System.Threading;
        global using System.Threading.Tasks;
        """, parseOptions);

    internal static readonly MetadataReference[] references = LoadReferences();

    private static MetadataReference[] LoadReferences()
    {
        using var console = Assembly.GetExecutingAssembly().GetManifestResourceStream("PlaygroundConsole.dll")!;
        return
        [
            .. Basic.Reference.Assemblies.Net100.ReferenceInfos.All
                .Where(r => r.FileName != "System.Console.dll")
                .Select(r => MetadataReference.CreateFromImage(
                    r.ImageBytes, documentation: new LibraryDocumentation(Path.GetFileNameWithoutExtension(r.FileName)))),
            MetadataReference.CreateFromStream(console, documentation: new LibraryDocumentation("System.Console")),
        ];
    }

    public static PlaygroundDiagnostic[] Check(string[] fileNames, string[] contents)
        => ToPlaygroundDiagnostics(CreateCompilation(fileNames, contents).GetDiagnostics());

    public static (CompiledProgram? Program, PlaygroundDiagnostic[] Diagnostics) Compile(string[] fileNames, string[] contents)
    {
        var compilation = CreateCompilation(fileNames, contents);
        using var assembly = new MemoryStream();
        using var symbols = new MemoryStream();
        var result = compilation.Emit(assembly, symbols,
            options: new EmitOptions(debugInformationFormat: DebugInformationFormat.PortablePdb));
        var diagnostics = ToPlaygroundDiagnostics(result.Diagnostics);
        return result.Success
            ? (new(assembly.ToArray(), symbols.ToArray(), compilation.GetEntryPoint(default)!.MetadataName), diagnostics)
            : (null, diagnostics);
    }

    // A unique assembly name per run, as assemblies of earlier runs stay loaded.
    private static CSharpCompilation CreateCompilation(string[] fileNames, string[] contents)
        => CSharpCompilation.Create(
            $"Student{Guid.NewGuid():N}",
            [
                implicitUsings,
                .. fileNames.Zip(contents)
                    .Where(file => file.First.EndsWith(".cs", StringComparison.OrdinalIgnoreCase))
                    .Select(file => CSharpSyntaxTree.ParseText(
                        SourceText.From(file.Second, System.Text.Encoding.UTF8), parseOptions, file.First)),
            ],
            references,
            compilationOptions);

    private static PlaygroundDiagnostic[] ToPlaygroundDiagnostics(IEnumerable<Diagnostic> diagnostics)
        => [.. diagnostics
            .Where(d => d.Severity >= DiagnosticSeverity.Warning && !d.IsSuppressed)
            .Select(d =>
            {
                var span = d.Location.GetLineSpan();
                return new PlaygroundDiagnostic(
                    span.Path ?? "", d.Id, d.Severity == DiagnosticSeverity.Error ? "error" : "warning", d.GetMessage(),
                    span.StartLinePosition.Line + 1, span.StartLinePosition.Character + 1,
                    span.EndLinePosition.Line + 1, span.EndLinePosition.Character + 1);
            })
            .OrderBy(d => d.File).ThenBy(d => d.StartLine).ThenBy(d => d.StartColumn)];
}
