namespace MultiBiteDesktop.Controls;

// A WebView whose cookies/localStorage are isolated per DataStoreId, so each
// WhatsApp Web account keeps its own persistent, independent login session.
// See Platforms/MacCatalyst/IsolatedWebViewHandler.cs for the platform wiring.
public class IsolatedWebView : WebView
{
    public static readonly BindableProperty DataStoreIdProperty =
        BindableProperty.Create(nameof(DataStoreId), typeof(string), typeof(IsolatedWebView), string.Empty);

    public string DataStoreId
    {
        get => (string)GetValue(DataStoreIdProperty);
        set => SetValue(DataStoreIdProperty, value);
    }
}
