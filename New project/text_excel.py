import pandas as pd
import glob

def load_and_clean_excel(file_path):
    raw_df = pd.read_excel(file_path, header=None)
    header_idx = None
    for idx, row in raw_df.iterrows():
        if any(str(val).strip().upper() == 'DATE' for val in row.values if pd.notna(val)):
            header_idx = idx
            break
            
    if header_idx is None:
        raise ValueError("Could not find DATE column in Excel file")
        
    df = pd.read_excel(file_path, header=header_idx)
    # Strip whitespace from column names and make uppercase
    df.columns = [str(c).strip().upper() for c in df.columns]
    
    # Drop completely empty columns
    df = df.dropna(axis=1, how='all')
    
    # Drop rows where DATE is NaN
    df = df.dropna(subset=['DATE'])
    
    # Convert DATE to datetime
    df['DATE'] = pd.to_datetime(df['DATE'], errors='coerce')
    # Drop any that couldn't be parsed
    df = df.dropna(subset=['DATE'])
    
    df['Date'] = df['DATE']
    df.set_index('Date', inplace=True)
    df.sort_index(inplace=True)
    
    cols_to_keep = ['OPEN', 'HIGH', 'LOW', 'CLOSE', 'VOLUME']
    for col in cols_to_keep:
        if col in df.columns:
            if df[col].dtype == object:
                df[col] = df[col].astype(str).str.replace(',', '')
            df[col] = pd.to_numeric(df[col], errors='coerce')
            
    return df

for f in glob.glob('data/*.xlsx'):
    print(f"Testing {f}:")
    try:
        df = load_and_clean_excel(f)
        print(f"  Rows: {len(df)}")
        print(f"  Columns: {list(df.columns)}")
        print(f"  Head:\n{df[['OPEN', 'CLOSE']].head(2)}")
    except Exception as e:
        print(f"  Error: {e}")

