using System.Diagnostics.CodeAnalysis;
using System.Text;
using Playground;

namespace System;

/// <summary>
/// The <c>Console</c> that student programs are compiled against. In a browser,
/// the framework's own Console throws PlatformNotSupportedException for colors,
/// cursor movement and all input. Having the same name and namespace keeps
/// student code and compiler messages identical to a regular console app.
/// </summary>
public static class Console
{
    private static readonly TextWriter standardOut = new TerminalWriter();
    private static readonly TextWriter standardError = new TerminalWriter("\u001b[31m", "\u001b[39m");
    private static ConsoleColor foreground = ConsoleColor.Gray;
    private static ConsoleColor background = ConsoleColor.Black;

    // ConsoleColor orders its colors differently than the ANSI escape codes.
    private static readonly int[] ansiColors = [30, 34, 32, 36, 31, 35, 33, 37, 90, 94, 92, 96, 91, 95, 93, 97];

    internal static void Reset()
    {
        Out = standardOut;
        Error = standardError;
        In = new TerminalReader();
        foreground = ConsoleColor.Gray;
        background = ConsoleColor.Black;
    }

    public static TextWriter Out { get; private set; } = standardOut;
    public static TextWriter Error { get; private set; } = standardError;
    public static TextReader In { get; private set; } = new TerminalReader();
    public static bool IsInputRedirected => false;
    public static bool IsOutputRedirected => false;
    public static bool IsErrorRedirected => false;

    // Everything is UTF-8. The setters exist because Windows programs need them.
    public static Encoding OutputEncoding { get => Encoding.UTF8; set { } }
    public static Encoding InputEncoding { get => Encoding.UTF8; set { } }

    public static void SetOut(TextWriter newOut) => Out = newOut;
    public static void SetError(TextWriter newError) => Error = newError;
    public static void SetIn(TextReader newIn) => In = newIn;

    public static int Read() => In.Read();
    public static string? ReadLine() => In.ReadLine();
    public static bool KeyAvailable => Terminal.KeyAvailable;

    public static ConsoleKeyInfo ReadKey() => ReadKey(false);

    public static ConsoleKeyInfo ReadKey(bool intercept)
    {
        var key = Terminal.ReadKey();
        if (!intercept && key.KeyChar != '\0' && key.Key != ConsoleKey.Escape)
        {
            Terminal.Write(key.KeyChar.ToString());
        }

        return key;
    }

    public static ConsoleColor ForegroundColor
    {
        get => foreground;
        set
        {
            foreground = value;
            Terminal.Write($"\u001b[{ansiColors[(int)value]}m");
        }
    }

    public static ConsoleColor BackgroundColor
    {
        get => background;
        set
        {
            background = value;
            Terminal.Write($"\u001b[{ansiColors[(int)value] + 10}m");
        }
    }

    public static void ResetColor()
    {
        foreground = ConsoleColor.Gray;
        background = ConsoleColor.Black;
        Terminal.Write("\u001b[0m");
    }

    public static void Clear() => Terminal.Write("\u001b[2J\u001b[3J\u001b[H");
    public static void Beep() { }
    public static void Beep(int frequency, int duration) { }
    public static string Title { get; set; } = "";
    public static bool CursorVisible { set => Terminal.Write(value ? "\u001b[?25h" : "\u001b[?25l"); }

    public static int WindowWidth => Terminal.Columns();
    public static int WindowHeight => Terminal.Rows();
    public static int BufferWidth => Terminal.Columns();
    public static int BufferHeight => Terminal.Rows();

    public static int CursorLeft { get => GetCursorPosition().Left; set => SetCursorPosition(value, CursorTop); }
    public static int CursorTop { get => GetCursorPosition().Top; set => SetCursorPosition(CursorLeft, value); }
    public static (int Left, int Top) GetCursorPosition() => Terminal.GetCursorPosition();

    public static void SetCursorPosition(int left, int top)
    {
        ArgumentOutOfRangeException.ThrowIfNegative(left);
        ArgumentOutOfRangeException.ThrowIfNegative(top);
        Terminal.Write($"\u001b[{top + 1};{left + 1}H");
    }

    // Ctrl+C stops the program from the outside, so there is nothing to raise.
    public static event ConsoleCancelEventHandler? CancelKeyPress { add { } remove { } }

    public static void WriteLine() => Out.WriteLine();
    public static void WriteLine(bool value) => Out.WriteLine(value);
    public static void WriteLine(char value) => Out.WriteLine(value);
    public static void WriteLine(char[]? value) => Out.WriteLine(value);
    public static void WriteLine(decimal value) => Out.WriteLine(value);
    public static void WriteLine(double value) => Out.WriteLine(value);
    public static void WriteLine(float value) => Out.WriteLine(value);
    public static void WriteLine(int value) => Out.WriteLine(value);
    public static void WriteLine(uint value) => Out.WriteLine(value);
    public static void WriteLine(long value) => Out.WriteLine(value);
    public static void WriteLine(ulong value) => Out.WriteLine(value);
    public static void WriteLine(object? value) => Out.WriteLine(value);
    public static void WriteLine(string? value) => Out.WriteLine(value);
    public static void WriteLine(char[] buffer, int index, int count) => Out.WriteLine(buffer, index, count);
    public static void WriteLine([StringSyntax(StringSyntaxAttribute.CompositeFormat)] string format, object? arg0) => Out.WriteLine(format, arg0);
    public static void WriteLine([StringSyntax(StringSyntaxAttribute.CompositeFormat)] string format, object? arg0, object? arg1) => Out.WriteLine(format, arg0, arg1);
    public static void WriteLine([StringSyntax(StringSyntaxAttribute.CompositeFormat)] string format, object? arg0, object? arg1, object? arg2) => Out.WriteLine(format, arg0, arg1, arg2);
    public static void WriteLine([StringSyntax(StringSyntaxAttribute.CompositeFormat)] string format, params object?[]? arg) => Out.WriteLine(format, arg ?? []);
    public static void WriteLine([StringSyntax(StringSyntaxAttribute.CompositeFormat)] string format, params ReadOnlySpan<object?> arg) => Out.WriteLine(format, arg);
    public static void Write(bool value) => Out.Write(value);
    public static void Write(char value) => Out.Write(value);
    public static void Write(char[]? value) => Out.Write(value);
    public static void Write(decimal value) => Out.Write(value);
    public static void Write(double value) => Out.Write(value);
    public static void Write(float value) => Out.Write(value);
    public static void Write(int value) => Out.Write(value);
    public static void Write(uint value) => Out.Write(value);
    public static void Write(long value) => Out.Write(value);
    public static void Write(ulong value) => Out.Write(value);
    public static void Write(object? value) => Out.Write(value);
    public static void Write(string? value) => Out.Write(value);
    public static void Write(char[] buffer, int index, int count) => Out.Write(buffer, index, count);
    public static void Write([StringSyntax(StringSyntaxAttribute.CompositeFormat)] string format, object? arg0) => Out.Write(format, arg0);
    public static void Write([StringSyntax(StringSyntaxAttribute.CompositeFormat)] string format, object? arg0, object? arg1) => Out.Write(format, arg0, arg1);
    public static void Write([StringSyntax(StringSyntaxAttribute.CompositeFormat)] string format, object? arg0, object? arg1, object? arg2) => Out.Write(format, arg0, arg1, arg2);
    public static void Write([StringSyntax(StringSyntaxAttribute.CompositeFormat)] string format, params object?[]? arg) => Out.Write(format, arg ?? []);
    public static void Write([StringSyntax(StringSyntaxAttribute.CompositeFormat)] string format, params ReadOnlySpan<object?> arg) => Out.Write(format, arg);
}
