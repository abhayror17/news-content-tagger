# News Content Tagging & Analysis Tool

This powerful web application leverages the Google Gemini API to automatically analyze news video content. Users can upload a video file, and the tool will generate a detailed, interactive breakdown, including a visual timeline of news vs. ad segments, searchable reports for each news story, and a list of web sources used for grounding the analysis.


*(Note: Replace the above with a real screenshot of your application)*

## ✨ Key Features

*   **Effortless Video Upload**: Simple drag & drop or file selection for video files.
*   **AI-Powered Analysis**: Utilizes the Gemini 2.5 Pro model to understand and structure video content without manual intervention.
*   **Interactive Visual Timeline**: Quickly visualize the entire video segmented into "News" and "Ad" blocks. Click any segment to jump to that point in the video.
*   **Detailed Story Reports**: For every news segment, the tool extracts and organizes key information into a structured report, including:
    *   Headline and Summary
    *   Story Genre & Format
    *   Identified Personalities (Anchors, Reporters, Guests)
    *   Geographical Focus
    *   On-screen Graphics and Ticker Text
*   **Accurate & Verifiable**: Employs Google Search grounding to enhance the accuracy of extracted information and provides a list of source URLs.
*   **Full-Text Search**: Instantly search across all generated reports to find specific topics, names, or keywords.
*   **Data Export**: Download the comprehensive analysis data as either a JSON or CSV file for offline use and further processing.
*   **Responsive Design**: A clean, modern, and fully responsive UI that works seamlessly on desktop and mobile devices.

## ⚙️ How It Works

The application follows a sophisticated client-side process to analyze video content:

1.  **Video Upload**: The user selects a video file from their local machine.
2.  **Frame Extraction**: The frontend uses the browser's capabilities to process the video locally. It creates `<video>` and `<canvas>` elements to seek through the video and capture frames as JPEGs (encoded in Base64) at a rate of one frame every two seconds.
3.  **Prompt Engineering**: A detailed prompt is constructed, instructing the Gemini model to act as an expert news analyst. This prompt specifies the required output format: a timeline summary and a series of structured reports for each news story.
4.  **API Request**: The captured frames and the engineered prompt are sent in a single, multi-modal request to the Gemini 2.5 Pro model. The request also enables the `googleSearch` tool for grounding.
5.  **AI Analysis**: Gemini processes the sequence of frames, understands the content, identifies segments, searches the web for verification, and generates a comprehensive text analysis based on the prompt's instructions.
6.  **Parsing & Display**: The frontend receives the response from the API. It parses the structured text to separate the timeline segments, detailed reports, and source links. This data is then used to render the interactive UI components.

## 🛠️ Tech Stack

*   **Frontend**: React (with Hooks), TypeScript
*   **AI Model**: Google Gemini 2.5 Pro
*   **Styling**: Modern CSS with Custom Properties for easy theming.
*   **Dependencies**: Imported via CDN using import maps (no build step required).

## 🚀 Running the Project Locally

This project is set up as a simple static web application and does not require a complex build process.

### Prerequisites

1.  A modern web browser (e.g., Chrome, Firefox).
2.  A Google Gemini API Key.

### Setup

1.  **Clone the repository:**
    ```bash
    git clone https://github.com/your-username/news-content-tagger.git
    cd news-content-tagger
    ```

2.  **Set up your API Key:**
    The application loads the Gemini API key from `process.env.API_KEY`. To provide it, you'll need to run it in an environment that can inject this variable. The easiest way is to use a simple local development server.

3.  **Serve the files:**
    You can use any simple static file server. If you have Node.js installed, you can use `serve`:
    ```bash
    # Install serve globally if you haven't already
    npm install -g serve

    # Start the server
    serve .
    ```
    This will host the `index.html` file on a local port (e.g., `http://localhost:3000`). You will need to configure your environment to set the `API_KEY`.

    Alternatively, use a tool like the [Live Server extension](https://marketplace.visualstudio.com/items?itemName=ritwickdey.LiveServer) in VS Code.

4.  **Access the application:**
    Open your web browser and navigate to the local URL provided by your server. You can now upload a video and begin the analysis.
![WhatsApp Image 2025-10-22 at 4 05 33 PM (2)](https://github.com/user-attachments/assets/33d66ad6-6691-4519-968e-0395f70ce3ea)
![WhatsApp Image 2025-10-22 at 4 05 33 PM (1)](https://github.com/user-attachments/assets/53b25f3f-6d37-4c78-9ca9-cc5065e6b4f3)

    
