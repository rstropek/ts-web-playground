int secret = Random.Shared.Next(1, 101);
int attempts = 0;
int guess = 0;

while (guess != secret)
{
    Console.Write("Your guess: ");
    if (!int.TryParse(Console.ReadLine(), out guess))
    {
        Console.WriteLine("Please enter a number.");
        continue;
    }

    attempts++;
    if (guess < secret)
    {
        Console.ForegroundColor = ConsoleColor.Yellow;
        Console.WriteLine("The secret number is higher.");
    }
    else if (guess > secret)
    {
        Console.ForegroundColor = ConsoleColor.Cyan;
        Console.WriteLine("The secret number is lower.");
    }

    Console.ResetColor();
}

Console.ForegroundColor = ConsoleColor.Green;
Console.WriteLine($"Correct! You needed {attempts} attempts.");
Console.ResetColor();
