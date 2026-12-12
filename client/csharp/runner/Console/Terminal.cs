namespace Playground;

/// <summary>
/// Connection between the student's <see cref="System.Console"/> and the
/// terminal in the browser. The runner fills in the delegates.
/// </summary>
internal static class Terminal
{
    public static Action<string> Write { get; set; } = _ => { };

    /// <summary>Next UTF-16 code unit from the keyboard, or -1 if there is none and block is false.</summary>
    public static Func<bool, int> ReadUnit { get; set; } = _ => -1;

    public static Func<int> Columns { get; set; } = () => 80;
    public static Func<int> Rows { get; set; } = () => 25;

    private static readonly Queue<ConsoleKeyInfo> pendingKeys = new();

    /// <summary>Called before every run, as the runtime is reused between programs.</summary>
    public static void Reset()
    {
        pendingKeys.Clear();
        Console.Reset();
    }

    public static bool KeyAvailable
    {
        get
        {
            if (pendingKeys.Count == 0)
            {
                var unit = ReadUnit(false);
                if (unit >= 0)
                {
                    pendingKeys.Enqueue(ParseKey((char)unit));
                }
            }

            return pendingKeys.Count > 0;
        }
    }

    public static ConsoleKeyInfo ReadKey()
        => pendingKeys.TryDequeue(out var key) ? key : ParseKey((char)ReadUnit(true));

    /// <summary>Asks the terminal for the cursor position. The answer arrives like keyboard input.</summary>
    public static (int Left, int Top) GetCursorPosition()
    {
        Write("\u001b[6n");
        while (true)
        {
            var unit = (char)ReadUnit(true);
            if (unit != '\u001b')
            {
                pendingKeys.Enqueue(ParseKey(unit));
                continue;
            }

            var sequence = ReadEscapeSequence();
            if (sequence is ['[', .. var position, 'R'] && position.Split(';') is [var row, var column])
            {
                return (int.Parse(column) - 1, int.Parse(row) - 1);
            }

            pendingKeys.Enqueue(ParseEscapeSequence(sequence));
        }
    }

    private static ConsoleKeyInfo ParseKey(char c) => c switch
    {
        '\u001b' => ParseEscapeSequence(ReadEscapeSequence()),
        '\r' or '\n' => new('\r', ConsoleKey.Enter, false, false, false),
        '\t' => new('\t', ConsoleKey.Tab, false, false, false),
        '\u007f' or '\b' => new('\b', ConsoleKey.Backspace, false, false, false),
        ' ' => new(' ', ConsoleKey.Spacebar, false, false, false),
        < ' ' => new(c, (ConsoleKey)(c + 'A' - 1), false, false, true),
        >= 'a' and <= 'z' => new(c, (ConsoleKey)char.ToUpperInvariant(c), false, false, false),
        >= 'A' and <= 'Z' => new(c, (ConsoleKey)c, true, false, false),
        >= '0' and <= '9' => new(c, (ConsoleKey)c, false, false, false),
        '+' => new(c, ConsoleKey.OemPlus, false, false, false),
        '-' => new(c, ConsoleKey.OemMinus, false, false, false),
        ',' => new(c, ConsoleKey.OemComma, false, false, false),
        '.' => new(c, ConsoleKey.OemPeriod, false, false, false),
        _ => new(c, default, false, false, false),
    };

    // The page delivers an escape sequence in one piece, so whatever is
    // available right now belongs to it. A lone escape is the Esc key.
    private static string ReadEscapeSequence()
    {
        var sequence = "";
        while (ReadUnit(false) is >= 0 and var unit)
        {
            sequence += (char)unit;
            var introducer = sequence.Length == 1 && unit is '[' or 'O';
            if (!introducer && (char.IsAsciiLetter((char)unit) || unit == '~'))
            {
                break;
            }
        }

        return sequence;
    }

    private static ConsoleKeyInfo ParseEscapeSequence(string sequence)
    {
        if (sequence == "")
        {
            return new('\u001b', ConsoleKey.Escape, false, false, false);
        }

        // Modifiers are encoded as a second parameter, e.g. ESC [ 1 ; 5 A for Ctrl+Up.
        var parts = sequence[1..^1].Split(';');
        var modifiers = parts.Length > 1 && int.TryParse(parts[1], out var m) ? m - 1 : 0;
        ConsoleKey key = (sequence[^1], parts[0]) switch
        {
            ('A', _) => ConsoleKey.UpArrow,
            ('B', _) => ConsoleKey.DownArrow,
            ('C', _) => ConsoleKey.RightArrow,
            ('D', _) => ConsoleKey.LeftArrow,
            ('H', _) => ConsoleKey.Home,
            ('F', _) => ConsoleKey.End,
            ('P', _) => ConsoleKey.F1,
            ('Q', _) => ConsoleKey.F2,
            ('R', _) => ConsoleKey.F3,
            ('S', _) => ConsoleKey.F4,
            ('Z', _) => ConsoleKey.Tab,
            ('~', "2") => ConsoleKey.Insert,
            ('~', "3") => ConsoleKey.Delete,
            ('~', "5") => ConsoleKey.PageUp,
            ('~', "6") => ConsoleKey.PageDown,
            ('~', "15") => ConsoleKey.F5,
            ('~', "17") => ConsoleKey.F6,
            ('~', "18") => ConsoleKey.F7,
            ('~', "19") => ConsoleKey.F8,
            ('~', "20") => ConsoleKey.F9,
            ('~', "21") => ConsoleKey.F10,
            ('~', "23") => ConsoleKey.F11,
            ('~', "24") => ConsoleKey.F12,
            _ => default,
        };

        var shift = (modifiers & 1) != 0 || sequence == "[Z";
        return new('\0', key, shift, (modifiers & 2) != 0, (modifiers & 4) != 0);
    }
}

internal sealed class TerminalWriter(string prefix = "", string suffix = "") : TextWriter
{
    public override System.Text.Encoding Encoding => System.Text.Encoding.UTF8;
    public override void Write(char value) => Write(value.ToString());
    public override void Write(char[] buffer, int index, int count) => Write(new string(buffer, index, count));

    public override void Write(string? value)
    {
        if (!string.IsNullOrEmpty(value))
        {
            Terminal.Write(prefix + value + suffix);
        }
    }

    // One call per line instead of two, the terminal is a thread away.
    public override void WriteLine(string? value) => Write(value + NewLine);
    public override void WriteLine() => Write(NewLine);
}

/// <summary>Reads lines from the keyboard, including the echo and backspace a real terminal provides.</summary>
internal sealed class TerminalReader : TextReader
{
    private string buffer = "";

    public override int Peek() => buffer.Length > 0 ? buffer[0] : -1;

    public override int Read()
    {
        if (buffer.Length == 0)
        {
            if (ReadLineFromKeyboard() is not { } line)
            {
                return -1;
            }

            buffer = line + "\n";
        }

        var c = buffer[0];
        buffer = buffer[1..];
        return c;
    }

    public override string? ReadLine()
    {
        if (buffer.Length > 0)
        {
            var rest = buffer.TrimEnd('\n');
            buffer = "";
            return rest;
        }

        return ReadLineFromKeyboard();
    }

    private static string? ReadLineFromKeyboard()
    {
        var line = new System.Text.StringBuilder();
        while (true)
        {
            var key = Terminal.ReadKey();
            switch (key.Key)
            {
                case ConsoleKey.Enter:
                    Terminal.Write("\n");
                    return line.ToString();
                case ConsoleKey.Backspace:
                    if (line.Length > 0)
                    {
                        var isPair = line.Length > 1 && char.IsLowSurrogate(line[^1]);
                        line.Length -= isPair ? 2 : 1;
                        Terminal.Write(isPair ? "\b\b  \b\b" : "\b \b");
                    }
                    break;
                // End of input: Ctrl+D on Linux and macOS, Ctrl+Z on Windows.
                case ConsoleKey.D or ConsoleKey.Z when key.Modifiers == ConsoleModifiers.Control && line.Length == 0:
                    Terminal.Write("\n");
                    return null;
                default:
                    if (key.KeyChar == '\t' || !char.IsControl(key.KeyChar))
                    {
                        line.Append(key.KeyChar);
                        Terminal.Write(key.KeyChar.ToString());
                    }
                    break;
            }
        }
    }
}
