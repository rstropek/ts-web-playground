Check.Result(IsAllDigits("1234"), true);
Check.Result(IsAllDigits("12a4"), false);

Check.Result(RemoveCharacter("12 34 56", ' '), "123456");
Check.Result(RemoveCharacter("banana", 'a'), "bnn");

Check.Result(DigitSum(7), 7);
Check.Result(DigitSum(18), 9);

Check.Result(IsValidCardNumber("2718 2818 2845 8567"), true);
Check.Result(IsValidCardNumber("2718 2818 2845 8568"), false);
Check.Result(IsValidCardNumber("2718 2818"), false);
Check.Result(IsValidCardNumber("2718 2818 2845 856x"), false);

Console.Write("Card number: ");
string input = Console.ReadLine()!;
while (input != "")
{
    if (IsValidCardNumber(input))
    {
        Console.ForegroundColor = ConsoleColor.Green;
        Console.WriteLine("Thank you for your order!");
    }
    else
    {
        Console.ForegroundColor = ConsoleColor.Red;
        Console.WriteLine("This card number is invalid.");
    }
    Console.ResetColor();

    Console.Write("Card number: ");
    input = Console.ReadLine()!;
}

/// <summary>Checks whether a text consists only of digits.</summary>
/// <param name="text">Text to check (e.g. "1234")</param>
/// <returns>true if all characters are digits, otherwise false</returns>
static bool IsAllDigits(string text)
{
    for (int i = 0; i < text.Length; i++)
    {
        if (text[i] < '0' || text[i] > '9')
        {
            return false;
        }
    }

    return true;
}

/// <summary>Removes a character from a text.</summary>
/// <param name="text">Original text (e.g. "12 34")</param>
/// <param name="characterToRemove">Character to remove (e.g. ' ')</param>
/// <returns>The text without the character (e.g. "1234")</returns>
static string RemoveCharacter(string text, char characterToRemove)
{
    string result = "";
    for (int i = 0; i < text.Length; i++)
    {
        if (text[i] != characterToRemove)
        {
            result += text[i];
        }
    }

    return result;
}

/// <summary>Calculates the sum of all digits of a number.</summary>
/// <param name="number">A positive number (e.g. 18)</param>
/// <returns>The sum of the digits (e.g. 9)</returns>
static int DigitSum(int number)
{
    int sum = 0;
    while (number > 0)
    {
        sum += number % 10;
        number /= 10;
    }

    return sum;
}

/// <summary>Checks whether a credit card number is valid.</summary>
/// <param name="cardNumber">Card number, may contain spaces (e.g. "2718 2818 2845 8567")</param>
/// <returns>true if the number is valid, otherwise false</returns>
static bool IsValidCardNumber(string cardNumber)
{
    string digits = RemoveCharacter(cardNumber, ' ');
    if (digits.Length != 16 || !IsAllDigits(digits))
    {
        return false;
    }

    int sum = 0;
    for (int i = 0; i < digits.Length; i++)
    {
        int digit = digits[i] - '0';
        if (i % 2 == 0)
        {
            sum += DigitSum(digit * 2);
        }
        else
        {
            sum += digit;
        }
    }

    return sum % 10 == 0;
}
