using Microsoft.Maui.Handlers;
using Microsoft.UI.Xaml.Controls;
using Microsoft.Web.WebView2.Core;
using MultiBiteDesktop.Controls;

namespace MultiBiteDesktop.Platforms.Windows;

// Gives each IsolatedWebView its own persistent WebView2 profile (cookies,
// localStorage, IndexedDB) via a dedicated UserDataFolder per account, so
// WhatsApp Web sessions never share or clobber each other's login.
//
// UNVERIFIED: written without a Windows machine to build/run on. WebView2's
// per-profile UserDataFolder API is stable and well documented, but this
// exact handler wiring (skipping MAUI's own default CoreWebView2
// initialization so ours wins) has not been tested end to end. Debug on
// Windows before relying on it.
public class IsolatedWebViewHandler : WebViewHandler
{
    protected override WebView2 CreatePlatformView() => new WebView2();

    protected override void ConnectHandler(WebView2 platformView)
    {
        // Deliberately not calling base.ConnectHandler here — MAUI's default
        // WebViewHandler would call EnsureCoreWebView2Async() with no
        // environment, locking in the shared default profile before we get a
        // chance to. We initialize CoreWebView2 ourselves with a per-account
        // UserDataFolder instead, then navigate manually once it's ready.
        _ = InitializeAsync(platformView);
    }

    private async Task InitializeAsync(WebView2 platformView)
    {
        var accountId = (VirtualView as IsolatedWebView)?.DataStoreId;
        var userDataFolder = Path.Combine(
            FileSystem.AppDataDirectory,
            "WebView2Profiles",
            string.IsNullOrEmpty(accountId) ? "default" : accountId);
        Directory.CreateDirectory(userDataFolder);

        var environment = await global::Microsoft.Web.WebView2.Core.CoreWebView2Environment.CreateAsync(
            null, userDataFolder, (CoreWebView2EnvironmentOptions?)null);
        await platformView.EnsureCoreWebView2Async(environment);

        var url = (VirtualView?.Source as UrlWebViewSource)?.Url;
        if (!string.IsNullOrEmpty(url))
        {
            platformView.CoreWebView2.Navigate(url);
        }
    }

    protected override void DisconnectHandler(WebView2 platformView)
    {
        platformView.Close();
        base.DisconnectHandler(platformView);
    }
}
