const int HEIGHT = 12; // Number of rows of the crown
const int TRUNK_WIDTH = 3;
const int TRUNK_HEIGHT = 2;

Console.Clear();
Console.CursorVisible = false;

while (!Console.KeyAvailable)
{
    Console.SetCursorPosition(0, 0);

    // Tip
    for (int i = 0; i < HEIGHT; i++)
    {
        Console.Write(" ");
    }
    Console.ForegroundColor = ConsoleColor.Yellow;
    Console.WriteLine("*");

    // Crown
    for (int row = 0; row < HEIGHT; row++)
    {
        for (int i = 0; i < HEIGHT - row; i++)
        {
            Console.Write(" ");
        }

        for (int i = 0; i < row * 2 + 1; i++)
        {
            if (Random.Shared.Next(8) == 0)
            {
                switch (Random.Shared.Next(4))
                {
                    case 0: Console.ForegroundColor = ConsoleColor.Red; break;
                    case 1: Console.ForegroundColor = ConsoleColor.Yellow; break;
                    case 2: Console.ForegroundColor = ConsoleColor.Cyan; break;
                    case 3: Console.ForegroundColor = ConsoleColor.Magenta; break;
                }
                Console.Write("o");
            }
            else
            {
                Console.ForegroundColor = ConsoleColor.Green;
                Console.Write("#");
            }
        }

        Console.WriteLine();
    }

    // Trunk
    Console.ForegroundColor = ConsoleColor.DarkRed;
    for (int row = 0; row < TRUNK_HEIGHT; row++)
    {
        for (int i = 0; i < HEIGHT - TRUNK_WIDTH / 2; i++)
        {
            Console.Write(" ");
        }
        for (int i = 0; i < TRUNK_WIDTH; i++)
        {
            Console.Write("|");
        }
        Console.WriteLine();
    }

    Thread.Sleep(400);
}

Console.ResetColor();
Console.CursorVisible = true;
