Console.Write("Enter a text: ");
string text = Console.ReadLine()!;

// Level 1 is the same without this loop and with a shift of 13.
for (int shift = 1; shift <= 25; shift++)
{
    string result = "";
    for (int i = 0; i < text.Length; i++)
    {
        char c = text[i];
        if (c >= 'a' && c <= 'z')
        {
            result += (char)('a' + (c - 'a' + shift) % 26);
        }
        else if (c >= 'A' && c <= 'Z')
        {
            result += (char)('A' + (c - 'A' + shift) % 26);
        }
        else
        {
            result += c;
        }
    }

    Console.WriteLine($"{shift}: {result}");
}
