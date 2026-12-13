using System.Reflection;
using System.Runtime.InteropServices.JavaScript;
using System.Runtime.Versioning;
using System.Text.Json;
using System.Text.Json.Serialization;
using Playground;

[assembly: SupportedOSPlatform("browser")]

Terminal.Write = Host.Write;
Terminal.ReadUnit = Host.ReadUnit;
Terminal.Columns = Host.Columns;
Terminal.Rows = Host.Rows;

// Waiting for a queued task only works on a single thread if the waiting thread
// can run the task itself. It can do so once it has served the thread pool.
// Without this, the compiler fails when it writes debug symbols.
await Task.Run(() => { });

public record RunResult(PlaygroundDiagnostic[] Diagnostics, bool Started, string? Exception);

[JsonSourceGenerationOptions(PropertyNamingPolicy = JsonKnownNamingPolicy.CamelCase)]
[JsonSerializable(typeof(RunResult))]
[JsonSerializable(typeof(PlaygroundDiagnostic[]))]
[JsonSerializable(typeof(Completions))]
[JsonSerializable(typeof(Description))]
[JsonSerializable(typeof(CompletionEdit))]
[JsonSerializable(typeof(Signatures))]
internal partial class ResultJson : JsonSerializerContext;

/// <summary>Called by and calling into wwwroot/worker.js.</summary>
public static partial class Host
{
    [JSImport("write", "terminal")]
    internal static partial void Write(string text);

    [JSImport("readUnit", "terminal")]
    internal static partial int ReadUnit(bool block);

    [JSImport("columns", "terminal")]
    internal static partial int Columns();

    [JSImport("rows", "terminal")]
    internal static partial int Rows();

    /// <summary>Reports the warnings of a program that is about to start.</summary>
    [JSImport("compiled", "terminal")]
    internal static partial void Compiled(string diagnostics);

    [JSExport]
    internal static string Check(string[] fileNames, string[] contents)
        => JsonSerializer.Serialize(Compiler.Check(fileNames, contents), ResultJson.Default.PlaygroundDiagnosticArray);

    [JSExport]
    internal static async Task<string> Run(string[] fileNames, string[] contents)
        => JsonSerializer.Serialize(await CompileAndRun(fileNames, contents), ResultJson.Default.RunResult);

    // IntelliSense. Available once worker.js has loaded the assemblies it needs.

    [JSExport]
    internal static void StartIntelliSense() => IntelliSense.Start();

    [JSExport]
    internal static Task WarmUpIntelliSense() => IntelliSense.WarmUp();

    [JSExport]
    internal static async Task<string> Complete(string[] fileNames, string[] contents, string fileName, int position, bool typedSpace)
        => JsonSerializer.Serialize(
            await IntelliSense.Complete(fileNames, contents, fileName, position, typedSpace), ResultJson.Default.Completions);

    [JSExport]
    internal static async Task<string> DescribeCompletion(int index)
        => JsonSerializer.Serialize(await IntelliSense.DescribeCompletion(index), ResultJson.Default.Description);

    [JSExport]
    internal static async Task<string> GetCompletionChange(int index)
        => JsonSerializer.Serialize(await IntelliSense.GetCompletionChange(index), ResultJson.Default.CompletionEdit);

    [JSExport]
    internal static async Task<string> GetSignatures(string[] fileNames, string[] contents, string fileName, int position)
        => JsonSerializer.Serialize(
            await IntelliSense.GetSignatures(fileNames, contents, fileName, position), ResultJson.Default.Signatures);

    [JSExport]
    internal static async Task<string> Hover(string[] fileNames, string[] contents, string fileName, int position)
        => JsonSerializer.Serialize(
            await IntelliSense.Hover(fileNames, contents, fileName, position), ResultJson.Default.Description);

    private static async Task<RunResult> CompileAndRun(string[] fileNames, string[] contents)
    {
        var (program, diagnostics) = Compiler.Compile(fileNames, contents);
        if (program is null)
        {
            return new(diagnostics, false, null);
        }

        // Other files of the exercise are data the program can open by name.
        foreach (var (name, content) in fileNames.Zip(contents))
        {
            if (!name.EndsWith(".cs", StringComparison.OrdinalIgnoreCase))
            {
                await File.WriteAllTextAsync(name, content);
            }
        }

        var assembly = Assembly.Load(program.Assembly, program.Symbols);
        var main = FindMain(assembly, program.EntryPointName);
        Terminal.Reset();
        Compiled(JsonSerializer.Serialize(diagnostics, ResultJson.Default.PlaygroundDiagnosticArray));
        try
        {
            var arguments = main.GetParameters().Length == 0 ? null : new object[] { Array.Empty<string>() };
            if (main.Invoke(null, BindingFlags.DoNotWrapExceptions, null, arguments, null) is Task task)
            {
                await task;
            }

            return new(diagnostics, true, null);
        }
        catch (Exception exception)
        {
            return new(diagnostics, true, ExceptionFormatter.Format(exception, assembly, program.Symbols));
        }
    }

    // For an async Main, the entry point of the assembly is a generated method
    // that blocks until the task has finished. The only thread of the browser
    // cannot do that, so the student's own method is called and awaited.
    private static MethodInfo FindMain(Assembly assembly, string name)
    {
        var entryPoint = assembly.EntryPoint!;
        return entryPoint.Name == name
            ? entryPoint
            : entryPoint.DeclaringType!
                .GetMethods(BindingFlags.Static | BindingFlags.Public | BindingFlags.NonPublic)
                .Single(m => m.Name == name && m.ReturnType.IsAssignableTo(typeof(Task)));
    }
}
