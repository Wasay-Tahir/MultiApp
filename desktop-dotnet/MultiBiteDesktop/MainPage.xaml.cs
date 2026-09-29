using MultiBiteDesktop.Controls;
using MultiBiteDesktop.Models;
using MultiBiteDesktop.Services;

namespace MultiBiteDesktop;

public partial class MainPage : ContentPage
{
    private readonly AccountStore _store = new();
    private readonly List<Account> _accounts;
    private readonly Dictionary<string, IsolatedWebView> _webviews = new();
    private readonly VerticalStackLayout _accountList = new() { Spacing = 1 };
    private readonly Grid _content = new();
    private readonly Label _empty = new()
    {
        Text = "Add an account to open WhatsApp Web",
        HorizontalOptions = LayoutOptions.Center,
        VerticalOptions = LayoutOptions.Center,
        TextColor = Color.FromArgb("#8696a0"),
    };
    private string? _activeId;

    public MainPage()
    {
        InitializeComponent();
        BuildLayout();

        _accounts = _store.Load();
        foreach (var account in _accounts) AddAccountRow(account);
        if (_accounts.Count > 0) Activate(_accounts[0]);
    }

    private void BuildLayout()
    {
        var sidebar = new Grid
        {
            RowDefinitions = { new RowDefinition(GridLength.Star), new RowDefinition(GridLength.Auto) },
            WidthRequest = 230,
            BackgroundColor = Color.FromArgb("#111b21"),
        };

        var scroll = new ScrollView { Content = _accountList };
        Grid.SetRow(scroll, 0);
        sidebar.Children.Add(scroll);

        var addBtn = new Button
        {
            Text = "+ Add account",
            Margin = 10,
            BackgroundColor = Color.FromArgb("#00a884"),
            TextColor = Color.FromArgb("#05231d"),
            FontAttributes = FontAttributes.Bold,
        };
        addBtn.Clicked += OnAddAccountClicked;
        Grid.SetRow(addBtn, 1);
        sidebar.Children.Add(addBtn);

        _content.Children.Add(_empty);

        var root = new Grid
        {
            ColumnDefinitions = { new ColumnDefinition(GridLength.Auto), new ColumnDefinition(GridLength.Star) },
        };
        Grid.SetColumn(sidebar, 0);
        Grid.SetColumn(_content, 1);
        root.Children.Add(sidebar);
        root.Children.Add(_content);

        Content = root;
    }

    private async void OnAddAccountClicked(object? sender, EventArgs e)
    {
        var label = await DisplayPromptAsync("New account", "Account name (e.g. Downtown location):");
        if (label is null) return;

        var account = _store.Add(_accounts, label);
        AddAccountRow(account);
        Activate(account);
    }

    private void AddAccountRow(Account account)
    {
        var row = new Grid
        {
            ColumnDefinitions = { new ColumnDefinition(GridLength.Star), new ColumnDefinition(GridLength.Auto) },
            Padding = new Thickness(14, 10),
            BackgroundColor = Color.FromArgb("#111b21"),
        };

        var label = new Label
        {
            Text = account.Label,
            TextColor = Colors.White,
            VerticalTextAlignment = TextAlignment.Center,
            LineBreakMode = LineBreakMode.TailTruncation,
        };
        Grid.SetColumn(label, 0);

        var remove = new Label
        {
            Text = "✕",
            TextColor = Color.FromArgb("#8696a0"),
            VerticalTextAlignment = TextAlignment.Center,
            Padding = new Thickness(6, 0),
        };
        Grid.SetColumn(remove, 1);
        var removeTap = new TapGestureRecognizer();
        removeTap.Tapped += async (_, _) => await RemoveAccount(account, row);
        remove.GestureRecognizers.Add(removeTap);

        row.Children.Add(label);
        row.Children.Add(remove);

        var rowTap = new TapGestureRecognizer();
        rowTap.Tapped += (_, _) => Activate(account);
        row.GestureRecognizers.Add(rowTap);

        _accountList.Children.Add(row);
    }

    private async Task RemoveAccount(Account account, View row)
    {
        var confirm = await DisplayAlert("Remove account", $"Remove \"{account.Label}\"? This logs it out.", "Remove", "Cancel");
        if (!confirm) return;

        _store.Remove(_accounts, account);
        _accountList.Children.Remove(row);

        if (_webviews.Remove(account.Id, out var webview))
            _content.Children.Remove(webview);

        if (_activeId == account.Id)
        {
            _activeId = null;
            _empty.IsVisible = true;
        }
    }

    private void Activate(Account account)
    {
        _activeId = account.Id;
        _empty.IsVisible = false;

        foreach (var (id, webview) in _webviews)
            webview.IsVisible = id == account.Id;

        if (!_webviews.ContainsKey(account.Id))
        {
            var webview = new IsolatedWebView { DataStoreId = account.DataStoreId, Source = "https://web.whatsapp.com" };
            _content.Children.Add(webview);
            _webviews[account.Id] = webview;
        }
    }
}
