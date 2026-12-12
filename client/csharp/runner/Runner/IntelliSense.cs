using System.Composition.Hosting;
using System.Text.RegularExpressions;
using System.Xml.Linq;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.Completion;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.CodeAnalysis.Host.Mef;
using Microsoft.CodeAnalysis.QuickInfo;
using Microsoft.CodeAnalysis.Text;

namespace Playground;

// All positions are offsets in the text, as Roslyn and Monaco both understand them.

/// <param name="Start">Start of the word that a completion replaces.</param>
public record Completions(int Start, CompletionEntry[] Items);

/// <param name="Insert">
/// The text to insert, or null if the completion is more than that, e.g. a
/// snippet. GetCompletionChange has the details then.
/// </param>
/// <param name="Using">The type needs a using directive, which GetCompletionChange returns.</param>
public record CompletionEntry(
    string Label, string Suffix, string Note, string Kind, string Sort, string Filter, string? Insert, bool Using, bool Preselect);

public record CompletionEdit(TextEdit[] Edits, int? Caret);
public record TextEdit(int Start, int End, string Text);

public record Description(string Signature, string Text);

public record Signatures(Signature[] Items, int ActiveSignature, int ActiveParameter);
public record Signature(string Label, string Text, SignatureParameter[] Parameters);
public record SignatureParameter(string Label, string Text);

/// <summary>Suggestions, parameter hints and descriptions, based on the same engine as Visual Studio.</summary>
public static partial class IntelliSense
{
    private static Solution solution = null!;
    private static ProjectId projectId = null!;
    private static readonly Dictionary<string, (DocumentId Id, string Content)> documents = [];

    // The latest suggestions, as the page asks for details of single ones later.
    private static Document? completedDocument;
    private static CompletionItem[] completions = [];

    public static void Start()
    {
        // Roslyn wants to cache data on disk and looks at the current process for
        // that. There is neither in a browser, so this part is left out.
        var parts = MefHostServices.DefaultAssemblies
            .SelectMany(assembly => assembly.GetTypes())
            .Where(type => type.Name != "DefaultPersistentStorageConfiguration");
        var services = MefHostServices.Create(new ContainerConfiguration().WithParts(parts).CreateContainer());

        projectId = ProjectId.CreateNewId();
        solution = new AdhocWorkspace(services).CurrentSolution
            .AddProject(ProjectInfo.Create(
                projectId, VersionStamp.Default, "Student", "Student", LanguageNames.CSharp,
                parseOptions: Compiler.parseOptions,
                compilationOptions: Compiler.compilationOptions,
                metadataReferences: Compiler.references))
            .AddDocument(DocumentId.CreateNewId(projectId), "", Compiler.implicitUsings.GetText());
    }

    /// <summary>
    /// The first request of every kind takes up to a second, so it should not be the
    /// student's. The pauses let the student's own requests and programs go first.
    /// </summary>
    public static async Task WarmUp()
    {
        foreach (var sample in (string[])["Console.", "\"\".", "C", "Math.Max(1, "])
        {
            var id = DocumentId.CreateNewId(projectId);
            var document = solution.AddDocument(id, "Sample.cs", SourceText.From(sample)).GetDocument(id)!;
            await Task.Delay(1);
            var items = await GetCompletions(document, sample.Length, CompletionTrigger.Invoke);
            await Task.Delay(1);
            await CompletionService.GetService(document)!.GetDescriptionAsync(document, items.ItemsList[0]);
            await Task.Delay(1);
            await GetSignatures(document, sample.Length);
        }
    }

    private static Task<CompletionList> GetCompletions(Document document, int position, CompletionTrigger trigger)
        => CompletionService.GetService(document)!.GetCompletionsAsync(document, position, trigger: trigger);

    private static Document Update(string[] fileNames, string[] contents, string fileName)
    {
        foreach (var (name, content) in fileNames.Zip(contents))
        {
            if (!name.EndsWith(".cs", StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }

            if (!documents.TryGetValue(name, out var document))
            {
                document = (DocumentId.CreateNewId(projectId), content);
                solution = solution.AddDocument(document.Id, name, SourceText.From(content));
            }
            else if (document.Content != content)
            {
                solution = solution.WithDocumentText(document.Id, SourceText.From(content));
            }

            documents[name] = (document.Id, content);
        }

        return solution.GetDocument(documents[fileName].Id)!;
    }

    public static async Task<Completions> Complete(
        string[] fileNames, string[] contents, string fileName, int position, bool typedSpace)
    {
        var document = Update(fileNames, contents, fileName);
        completedDocument = document;
        completions = [];

        // A space is only worth a suggestion in some places, e.g. after new or override.
        var trigger = typedSpace ? CompletionTrigger.CreateInsertionTrigger(' ') : CompletionTrigger.Invoke;
        if (typedSpace && !CompletionService.GetService(document)!
            .ShouldTriggerCompletion(await document.GetTextAsync(), position, trigger))
        {
            return new(position, []);
        }

        var list = await GetCompletions(document, position, trigger);
        // Operators and conversions, e.g. "(byte)" after a dot, only confuse beginners.
        completions = [.. list.ItemsList.Where(item => !item.Tags.Contains("Operator"))];
        // Nobody asked for a list of everything, e.g. after the comma between two arguments.
        if (typedSpace && completions.Length > 100 && !completions.Any(IsPreselected))
        {
            completions = [];
        }

        return new(list.Span.Start, [.. completions.Select(ToEntry)]);
    }

    private static CompletionEntry ToEntry(CompletionItem item)
    {
        // Roslyn sorts types from namespaces without a using directive to the end this way.
        var needsUsing = item.IsComplexTextEdit && item.SortText.StartsWith('~');
        return new(
            item.DisplayText,
            item.DisplayTextSuffix,
            item.InlineDescription,
            item.Tags.FirstOrDefault() ?? "",
            item.SortText,
            item.FilterText,
            item.IsComplexTextEdit && !needsUsing ? null : item.Properties.GetValueOrDefault("InsertionText", item.DisplayText),
            needsUsing,
            IsPreselected(item));
    }

    private static bool IsPreselected(CompletionItem item) => item.Rules.MatchPriority >= MatchPriority.Preselect;

    public static async Task<Description?> DescribeCompletion(int index)
    {
        if (completedDocument is null || index >= completions.Length)
        {
            return null;
        }

        var description = await CompletionService.GetService(completedDocument)!
            .GetDescriptionAsync(completedDocument, completions[index]);
        var lines = (description?.Text ?? "").ReplaceLineEndings("\n").Split('\n', 2);
        return new(lines[0], lines.Length > 1 ? lines[1].Trim() : "");
    }

    public static async Task<CompletionEdit?> GetCompletionChange(int index)
    {
        if (completedDocument is null || index >= completions.Length)
        {
            return null;
        }

        var change = await CompletionService.GetService(completedDocument)!
            .GetChangeAsync(completedDocument, completions[index]);
        return new(
            [.. change.TextChanges.Select(c => new TextEdit(c.Span.Start, c.Span.End, c.NewText ?? ""))],
            change.NewPosition);
    }

    public static async Task<Description?> Hover(string[] fileNames, string[] contents, string fileName, int position)
    {
        var document = Update(fileNames, contents, fileName);
        var info = await QuickInfoService.GetService(document)!.GetQuickInfoAsync(document, position);
        if (info is null || info.Sections.IsEmpty)
        {
            return null;
        }

        return new(
            info.Sections[0].Text,
            string.Join("\n\n", info.Sections.Skip(1).Select(section => section.Text.Trim()).Where(text => text != "")));
    }

    /// <summary>Roslyn has this feature, too, but does not make it available to others.</summary>
    public static Task<Signatures?> GetSignatures(string[] fileNames, string[] contents, string fileName, int position)
        => GetSignatures(Update(fileNames, contents, fileName), position);

    private static async Task<Signatures?> GetSignatures(Document document, int position)
    {
        var root = (await document.GetSyntaxRootAsync())!;
        var arguments = FindArguments(root, position);
        if (arguments is null)
        {
            return null;
        }

        var model = (await document.GetSemanticModelAsync())!;
        var methods = GetMethods(model, arguments.Parent!)
            .OrderBy(method => method.Parameters.Length)
            .ToArray();
        if (methods.Length == 0)
        {
            return null;
        }

        var argument = arguments.Arguments.GetSeparators().Count(separator => separator.Span.End <= position);
        var current = model.GetSymbolInfo(arguments.Parent!).Symbol;
        var active = Array.FindIndex(methods, method => SymbolEqualityComparer.Default.Equals(method, current));
        // Without a match, the code is incomplete. Prefer what fits the arguments so far.
        if (active < 0 || !Accepts(methods[active], argument))
        {
            active = Enumerable.Range(0, methods.Length).MaxBy(i => Rate(model, methods[i], arguments, argument));
        }

        return new([.. methods.Select(ToSignature)], active, argument);
    }

    private static ArgumentListSyntax? FindArguments(SyntaxNode root, int position)
    {
        foreach (var node in root.FindToken(Math.Max(0, position - 1)).Parent!.AncestorsAndSelf())
        {
            switch (node)
            {
                case ArgumentListSyntax list
                    when list.OpenParenToken.Span.End <= position
                        && (list.CloseParenToken.IsMissing || position <= list.CloseParenToken.SpanStart):
                    return list;
                // The body of a lambda expression has its own calls.
                case BlockSyntax:
                    return null;
            }
        }

        return null;
    }

    private static IEnumerable<IMethodSymbol> GetMethods(SemanticModel model, SyntaxNode call)
    {
        if (call is not InvocationExpressionSyntax { Expression: var expression })
        {
            return model.GetMemberGroup(call).OfType<IMethodSymbol>();
        }

        var methods = model.GetMemberGroup(expression).OfType<IMethodSymbol>().ToArray();
        return methods.Length == 0 && model.GetTypeInfo(expression).Type is INamedTypeSymbol { DelegateInvokeMethod: { } invoke }
            ? [invoke]
            : methods;
    }

    private static bool Accepts(IMethodSymbol method, int argument)
        => argument < method.Parameters.Length || argument == 0 || method.Parameters is [.., { IsParams: true }];

    private static int Rate(SemanticModel model, IMethodSymbol method, ArgumentListSyntax arguments, int argument)
    {
        if (!Accepts(method, argument))
        {
            return -1;
        }

        var rating = 1;
        foreach (var (given, parameter) in arguments.Arguments.Zip(method.Parameters))
        {
            if (given.Expression.IsMissing)
            {
                break;
            }

            var conversion = model.ClassifyConversion(given.Expression, parameter.Type);
            if (!conversion.IsImplicit)
            {
                return 0;
            }

            rating += conversion.IsIdentity ? 2 : 1;
        }

        return rating;
    }

    private static Signature ToSignature(IMethodSymbol method)
    {
        var xml = method.GetDocumentationCommentXml();
        var documentation = string.IsNullOrWhiteSpace(xml) ? null : XElement.Parse(xml);
        return new(
            method.ToDisplayString(SymbolDisplayFormat.MinimallyQualifiedFormat),
            ToText(documentation?.Element("summary")),
            [.. method.Parameters.Select(parameter => new SignatureParameter(
                parameter.ToDisplayString(SymbolDisplayFormat.MinimallyQualifiedFormat),
                ToText(documentation?.Elements("param").FirstOrDefault(p => (string?)p.Attribute("name") == parameter.Name))))]);
    }

    private static string ToText(XElement? element)
    {
        if (element is null)
        {
            return "";
        }

        // References to other members have no content, e.g. <see cref="T:System.String" />.
        var text = string.Concat(element.DescendantNodes().Select(node => node switch
        {
            XText content => content.Value,
            XElement { IsEmpty: true } reference => ((string?)reference.FirstAttribute ?? "").Split(':')[^1].Split('(')[0].Split('.')[^1],
            _ => "",
        }));
        return Whitespace().Replace(text, " ").Trim();
    }

    [GeneratedRegex(@"\s+")]
    private static partial Regex Whitespace();
}
