// Current setting, always between 0 and 100. The variable must be global
// because its value has to be remembered between the clicks.
let setting: number = 50;

function setup() {
    createCanvas(400, 240);
    background("white");
    angleMode(DEGREES);
    textAlign(CENTER, CENTER);

    // Buttons. They never change, so we have to draw them only once.
    noStroke();
    fill("lightgray");
    rect(20, 70, 60, 60);
    rect(320, 70, 60, 60);

    fill("black");
    textSize(40);
    text("-", 50, 100);
    text("+", 350, 100);

    // Initial state: The setting is 50, so the right half of the circle is
    // filled. -90 degrees is the top of the circle, 90 degrees is the bottom.
    fill("green");
    arc(200, 100, 160, 160, -90, 90);

    noFill();
    stroke("green");
    strokeWeight(4);
    circle(200, 100, 160);

    noStroke();
    fill("black");
    textSize(30);
    text(setting, 200, 212);
}

function mouseClicked() {
    // Both buttons have the same y coordinates, so we have to check them only once
    if (mouseY > 70 && mouseY < 130) {
        if (mouseX > 20 && mouseX < 80) {
            // Click on "-" button. Do not go below 0.
            if (setting > 0) {
                setting -= 10;
            }
        } else if (mouseX > 320 && mouseX < 380) {
            // Click on "+" button. Do not go above 100.
            if (setting < 100) {
                setting += 10;
            }
        }
    }

    // Find out the color for the current setting. The setting is OK (green)
    // if it is greater than 20 AND less than 80.
    let color: string = "red";
    if (setting > 20 && setting < 80) {
        color = "green";
    }

    // Remove the old circle and the old number by drawing a white
    // rectangle between the two buttons.
    noStroke();
    fill("white");
    rect(100, 0, 200, 240);

    // Filled part of the circle. A full circle has 360 degrees, so each of the
    // 100 steps has 3.6 degrees. We start at the top of the circle (-90 degrees).
    fill(color);
    arc(200, 100, 160, 160, -90, -90 + setting * 3.6);

    // Outline of the circle
    noFill();
    stroke(color);
    strokeWeight(4);
    circle(200, 100, 160);

    // Current setting as text below the circle
    noStroke();
    fill("black");
    textSize(30);
    text(setting, 200, 212);
}
